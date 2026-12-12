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
 *   Stage 4 — Zoya (`qa-design-critic`)  : Executable HTML/JS/Mobile/Security QA + Auto-Repair (`QA_CRITIC_REPAIR`, `QA_CRITIC_PASSED`)
 */

import { sanitizeMediaUrl, scanForSecrets } from '../core/security.ts';
import {
  buildQrMicroAppBundle,
  buildTablesQrSheet,
  createMicroAppSignedToken,
  QR_MICRO_APP_TYPES,
  verifyMicroAppSignedToken,
} from './qrMicroApps.mjs';
import {
  DESIGN_DNA_ARCHETYPES,
  DESIGN_DNA_CATALOG,
  listDesignDnaCatalog,
  renderCreative3DStageSnippet,
  selectDesignDna,
} from './designDnaCatalog.ts';

export {
  DESIGN_DNA_ARCHETYPES,
  DESIGN_DNA_CATALOG,
  listDesignDnaCatalog,
  renderCreative3DStageSnippet,
  selectDesignDna,
};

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
  return s ? toTitlePhrase(s) : 'Local Business Services';
}

function resolveBriefAddress(clientBrief) {
  if (!clientBrief || typeof clientBrief !== 'object') return null;
  const raw = clientBrief.address || clientBrief.city_address || clientBrief.location || '';
  const cleaned = sanitizeStudioField(raw, 180);
  return cleaned || null;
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

function buildBlockedImageUrlSet(clientBrief) {
  const list = Array.isArray(clientBrief?.blocked_raw_image_urls)
    ? clientBrief.blocked_raw_image_urls
    : [];
  const set = new Set();
  for (const raw of list) {
    const trimmed = String(raw || '').trim().toLowerCase();
    if (trimmed) set.add(trimmed);
    const safe = sanitizeMediaUrl(raw);
    if (safe) set.add(safe.trim().toLowerCase());
  }
  return set;
}

function sanitizeAllowedMediaUrl(rawUrl, blockedSet) {
  const safe = sanitizeMediaUrl(rawUrl);
  if (!safe) return null;
  if (blockedSet && blockedSet.has(safe.trim().toLowerCase())) return null;
  return safe;
}

function sanitizeBriefForStudio(clientBrief) {
  if (!clientBrief || typeof clientBrief !== 'object') return clientBrief;
  const ownerName = clientBrief.owner_name ? sanitizeStudioField(clientBrief.owner_name, 80) : null;
  const ownerQualification = clientBrief.owner_qualification
    ? sanitizeStudioField(clientBrief.owner_qualification, 80)
    : null;
  const resolvedAddress = resolveBriefAddress(clientBrief);
  const blockedSet = buildBlockedImageUrlSet(clientBrief);
  const blockedRawImageUrls = Array.isArray(clientBrief.blocked_raw_image_urls)
    ? [...new Set(clientBrief.blocked_raw_image_urls.map((u) => String(u || '').trim()).filter(Boolean))]
    : [];
  const safeLogoUrl = sanitizeAllowedMediaUrl(
    clientBrief.media_pack?.logo_url ?? clientBrief.logo_url,
    blockedSet,
  );
  const safeOwnerPhotoUrl = sanitizeAllowedMediaUrl(
    clientBrief.media_pack?.owner_photo_url ?? clientBrief.owner_photo_url,
    blockedSet,
  );
  const combinedGallery = [
    ...(Array.isArray(clientBrief.media_pack?.gallery_urls) ? clientBrief.media_pack.gallery_urls : []),
    ...(Array.isArray(clientBrief.gallery_images) ? clientBrief.gallery_images : []),
  ];
  const safeGalleryImages = [
    ...new Set(combinedGallery.map((u) => sanitizeAllowedMediaUrl(u, blockedSet)).filter(Boolean)),
  ].slice(0, 12);
  const safeVideoUrl = sanitizeMediaUrl(clientBrief.video_url);
  const safeBrochurePdfUrl = sanitizeMediaUrl(clientBrief.brochure_pdf_url);
  const safeMapUrl = sanitizeMediaUrl(clientBrief.map_url || clientBrief.google_maps_url);

  const rawServices = Array.isArray(clientBrief.services) ? clientBrief.services : [];
  const fallbackMenuServices =
    rawServices.length === 0 && Array.isArray(clientBrief.extracted_menu_items)
      ? clientBrief.extracted_menu_items
          .slice(0, 8)
          .map((item) => {
            const name = sanitizeStudioField(item?.name || '', 55);
            const price = Number(item?.priceInr);
            if (!name) return '';
            return Number.isFinite(price) && price > 0 ? `${name} (₹${Math.round(price)})` : name;
          })
          .filter(Boolean)
      : [];
  const servicesSource = rawServices.length > 0 ? rawServices : fallbackMenuServices;

  return {
    ...clientBrief,
    business_name: clientBrief.business_name ? sanitizeStudioField(clientBrief.business_name, 100) : '',
    owner_name: ownerName,
    owner_qualification: ownerQualification,
    business_timings: clientBrief.business_timings
      ? sanitizeStudioField(clientBrief.business_timings, 120)
      : null,
    address: resolvedAddress,
    ...(clientBrief.city_address !== undefined ? { city_address: resolvedAddress } : {}),
    google_maps_url: safeMapUrl,
    map_url: safeMapUrl,
    logo_url: safeLogoUrl,
    owner_photo_url: safeOwnerPhotoUrl,
    gallery_images: safeGalleryImages,
    media_pack: {
      logo_url: safeLogoUrl,
      owner_photo_url: safeOwnerPhotoUrl,
      gallery_urls: safeGalleryImages.slice(0, 8),
    },
    blocked_raw_image_urls: blockedRawImageUrls,
    video_url: safeVideoUrl,
    brochure_pdf_url: safeBrochurePdfUrl,
    brand_colors: clientBrief.brand_colors
      ? sanitizeStudioField(clientBrief.brand_colors, 60)
      : null,
    services: servicesSource
      .map((s) => sanitizeStudioField(s, 70))
      .filter((s) => isCleanStudioServiceTitle(s, ownerName)),
  };
}

function extractYouTubeEmbedUrl(url) {
  if (!url) return null;
  const safe = sanitizeMediaUrl(url);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    let videoId = null;
    if (host === 'youtu.be') {
      videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    } else if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com' || host === 'www.youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v');
      } else if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/shorts/')) {
        videoId = parsed.pathname.split('/')[2];
      }
    }
    if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}`;
    }
  } catch {
    return null;
  }
  return null;
}

function isDirectVideoFileUrl(url) {
  if (!url) return false;
  return /\.(?:mp4|webm|ogg)(?:\?[^#]*)?$/i.test(String(url));
}

function resolveClientMediaPack(clientBrief) {
  const blockedSet = buildBlockedImageUrlSet(clientBrief);
  const logoUrl = sanitizeAllowedMediaUrl(
    clientBrief?.media_pack?.logo_url ?? clientBrief?.logo_url,
    blockedSet,
  );
  const ownerPhotoUrl = sanitizeAllowedMediaUrl(
    clientBrief?.media_pack?.owner_photo_url ?? clientBrief?.owner_photo_url,
    blockedSet,
  );
  const rawGallery = [
    ...(Array.isArray(clientBrief?.media_pack?.gallery_urls) ? clientBrief.media_pack.gallery_urls : []),
    ...(Array.isArray(clientBrief?.gallery_images) ? clientBrief.gallery_images : []),
  ];
  const galleryImages = [
    ...new Set(rawGallery.map((u) => sanitizeAllowedMediaUrl(u, blockedSet)).filter(Boolean)),
  ].slice(0, 12);
  const videoUrl = sanitizeMediaUrl(clientBrief?.video_url);
  const youtubeEmbedUrl = extractYouTubeEmbedUrl(videoUrl);
  const directVideoUrl = !youtubeEmbedUrl && isDirectVideoFileUrl(videoUrl) ? videoUrl : null;
  const brochurePdfUrl = sanitizeMediaUrl(clientBrief?.brochure_pdf_url);
  const rawMap = sanitizeMediaUrl(clientBrief?.map_url || clientBrief?.google_maps_url);
  const mapUrl = rawMap && !STUDIO_CLI_FLAG_RE.test(rawMap) ? rawMap : null;

  return {
    logoUrl,
    ownerPhotoUrl,
    galleryImages,
    videoUrl,
    youtubeEmbedUrl,
    directVideoUrl,
    brochurePdfUrl,
    mapUrl,
    hasShowcaseMedia: Boolean(
      galleryImages.length > 0 || youtubeEmbedUrl || directVideoUrl || brochurePdfUrl,
    ),
  };
}

function renderBrandMarkHtml(logoUrl, monogram, safeBusinessName) {
  if (logoUrl) {
    return `<img class="brand-logo" src="${escapeHtml(logoUrl)}" alt="${safeBusinessName} logo" loading="eager" decoding="async" />`;
  }
  return `<span class="brand-mark" aria-hidden="true">${monogram}</span>`;
}

function renderLeaderPortraitVisualHtml(ownerPhotoUrl, leader) {
  if (ownerPhotoUrl) {
    return `<img class="leader-photo" src="${escapeHtml(ownerPhotoUrl)}" alt="${escapeHtml(leader.name)}" loading="lazy" decoding="async" />`;
  }
  return `<div class="leader-monogram" aria-hidden="true">${escapeHtml(leader.monogram)}</div>`;
}

function renderClientVideoBlockHtml(media, safeBusinessName) {
  if (media.youtubeEmbedUrl) {
    return `
          <div class="client-video-frame">
            <iframe src="${escapeHtml(media.youtubeEmbedUrl)}" title="${safeBusinessName} video tour" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
          </div>`;
  }
  if (media.directVideoUrl) {
    return `
          <div class="client-video-frame">
            <video controls playsinline preload="metadata" aria-label="${safeBusinessName} video">
              <source src="${escapeHtml(media.directVideoUrl)}" />
            </video>
          </div>`;
  }
  return '';
}

function renderClientBrochureBarHtml(media, safeBusinessName) {
  if (!media.brochurePdfUrl) return '';
  return `
        <div class="brochure-cta-bar">
          <div>
            <strong>Brochure &amp; Service Menu (PDF)</strong>
            <span>Download the complete ${safeBusinessName} brochure for offline viewing and family sharing.</span>
          </div>
          <a class="btn btn-primary" href="${escapeHtml(media.brochurePdfUrl)}" target="_blank" rel="noopener noreferrer">View / Download Brochure (PDF) &rarr;</a>
        </div>`;
}

function renderSinglePageMediaShowcaseHtml(media, safeBusinessName, locality) {
  if (!media.hasShowcaseMedia) return '';
  const galleryHtml =
    media.galleryImages.length > 0
      ? `
        <div class="client-gallery-grid">
          ${media.galleryImages
            .map(
              (imgUrl, idx) => `
          <figure class="client-gallery-card">
            <img class="client-gallery-photo" src="${escapeHtml(imgUrl)}" alt="${safeBusinessName} showcase photo ${idx + 1}" loading="lazy" decoding="async" />
          </figure>`,
            )
            .join('\n')}
        </div>`
      : '';

  const videoHtml = renderClientVideoBlockHtml(media, safeBusinessName);
  const brochureHtml = renderClientBrochureBarHtml(media, safeBusinessName);

  return `
    <section class="section" id="gallery">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Inside ${safeBusinessName}</div>
          <h2 class="section-title">Photos, Walkthrough &amp; Resources</h2>
          <p class="section-sub">Explore ${safeBusinessName}${locality ? ` in ${escapeHtml(locality)}` : ''} before your visit.</p>
        </div>
${galleryHtml}
${videoHtml}
${brochureHtml}
      </div>
    </section>`;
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

const INDUSTRY_TYPOGRAPHY = {
  dental_medical: {
    headingName: 'Fraunces',
    bodyName: 'Plus Jakarta Sans',
    headingFont: '"Fraunces", Georgia, "Times New Roman", serif',
    bodyFont: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
  },
  salon_spa: {
    headingName: 'Playfair Display',
    bodyName: 'Plus Jakarta Sans',
    headingFont: '"Playfair Display", Georgia, "Times New Roman", serif',
    bodyFont: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
  },
  restaurant_cafe: {
    headingName: 'Fraunces',
    bodyName: 'DM Sans',
    headingFont: '"Fraunces", Georgia, "Times New Roman", serif',
    bodyFont: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap',
  },
  gym_fitness: {
    headingName: 'Space Grotesk',
    bodyName: 'Plus Jakarta Sans',
    headingFont: '"Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    bodyFont: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap',
  },
  legal_consulting: {
    headingName: 'Playfair Display',
    bodyName: 'Inter',
    headingFont: '"Playfair Display", Georgia, "Times New Roman", serif',
    bodyFont: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Playfair+Display:wght@600;700&display=swap',
  },
  default: {
    headingName: 'Space Grotesk',
    bodyName: 'Plus Jakarta Sans',
    headingFont: '"Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    bodyFont: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    googleFontsHref:
      'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap',
  },
};

const INDUSTRY_PALETTES = {
  dental_medical: {
    themeMode: 'light',
    bg: '#F8FBFA',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceTinted: '#EDF7F5',
    surfaceAlt: '#F0FDFA',
    primary: '#0F766E',
    primaryDark: '#0B534D',
    soft: '#CCFBF1',
    ink: '#0F172A',
    muted: '#475569',
    accent: '#D97706',
    border: '#D7E6E4',
    hairline: 'rgba(15, 23, 42, 0.08)',
    headerBg: 'rgba(248, 251, 250, 0.88)',
    heroGradient: 'linear-gradient(135deg, #EDF7F5 0%, #F8FBFA 52%, #FFFFFF 100%)',
    heroMesh:
      'radial-gradient(640px circle at 10% 8%, rgba(15, 118, 110, 0.11), transparent 62%), radial-gradient(520px circle at 88% 18%, rgba(217, 119, 6, 0.08), transparent 60%)',
    cardShadow: '0 10px 28px -18px rgba(15, 23, 42, 0.22), 0 1px 2px rgba(15, 23, 42, 0.04)',
    cardShadowHover: '0 22px 42px -22px rgba(15, 118, 110, 0.28), 0 4px 12px rgba(15, 23, 42, 0.06)',
  },
  salon_spa: {
    themeMode: 'light',
    bg: '#FDFBF7',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceTinted: '#FAF1F3',
    surfaceAlt: '#FFF5F6',
    primary: '#881337',
    primaryDark: '#6B0F2B',
    soft: '#FFE4E6',
    ink: '#1C1917',
    muted: '#57534E',
    accent: '#B68A4C',
    border: '#EAE1D6',
    hairline: 'rgba(28, 25, 23, 0.08)',
    headerBg: 'rgba(253, 251, 247, 0.88)',
    heroGradient: 'linear-gradient(135deg, #FFF5F6 0%, #FDFBF7 56%, #FFFFFF 100%)',
    heroMesh:
      'radial-gradient(640px circle at 12% 10%, rgba(136, 19, 55, 0.09), transparent 62%), radial-gradient(520px circle at 88% 16%, rgba(182, 138, 76, 0.11), transparent 60%)',
    cardShadow: '0 10px 28px -18px rgba(28, 25, 23, 0.2), 0 1px 2px rgba(28, 25, 23, 0.04)',
    cardShadowHover: '0 22px 42px -22px rgba(136, 19, 55, 0.24), 0 4px 12px rgba(28, 25, 23, 0.06)',
  },
  gym_fitness: {
    themeMode: 'dark',
    bg: '#090F1D',
    surface: '#131D31',
    surfaceElevated: '#1A2742',
    surfaceTinted: '#102427',
    surfaceAlt: '#0F1829',
    primary: '#10B981',
    primaryDark: '#059669',
    soft: '#064E3B',
    ink: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#34D399',
    border: '#27354F',
    hairline: 'rgba(248, 250, 252, 0.1)',
    headerBg: 'rgba(9, 15, 29, 0.86)',
    heroGradient: 'linear-gradient(135deg, #0E172A 0%, #090F1D 58%, #0E1B2B 100%)',
    heroMesh:
      'radial-gradient(620px circle at 14% 12%, rgba(16, 185, 129, 0.16), transparent 60%), radial-gradient(500px circle at 88% 18%, rgba(56, 189, 248, 0.1), transparent 60%)',
    cardShadow: '0 14px 32px -18px rgba(0, 0, 0, 0.65), 0 1px 0 rgba(255, 255, 255, 0.04)',
    cardShadowHover: '0 24px 48px -20px rgba(16, 185, 129, 0.28), 0 4px 14px rgba(0, 0, 0, 0.45)',
  },
  restaurant_cafe: {
    themeMode: 'light',
    bg: '#FDF9F0',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceTinted: '#FBF0D9',
    surfaceAlt: '#FEF3C7',
    primary: '#78350F',
    primaryDark: '#451A03',
    soft: '#FDE68A',
    ink: '#1C1917',
    muted: '#57534E',
    accent: '#D97706',
    border: '#EEDCB8',
    hairline: 'rgba(28, 25, 23, 0.08)',
    headerBg: 'rgba(253, 249, 240, 0.88)',
    heroGradient: 'linear-gradient(135deg, #FEF3C7 0%, #FDF9F0 58%, #FFFFFF 100%)',
    heroMesh:
      'radial-gradient(620px circle at 10% 10%, rgba(120, 53, 15, 0.1), transparent 60%), radial-gradient(500px circle at 88% 16%, rgba(217, 119, 6, 0.12), transparent 60%)',
    cardShadow: '0 10px 28px -18px rgba(28, 25, 23, 0.22), 0 1px 2px rgba(28, 25, 23, 0.04)',
    cardShadowHover: '0 22px 42px -22px rgba(120, 53, 15, 0.24), 0 4px 12px rgba(28, 25, 23, 0.06)',
  },
  legal_consulting: {
    themeMode: 'light',
    bg: '#FAFBFD',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceTinted: '#EEF3FB',
    surfaceAlt: '#EFF6FF',
    primary: '#1E3A8A',
    primaryDark: '#172554',
    soft: '#DBEAFE',
    ink: '#0F172A',
    muted: '#475569',
    accent: '#2563EB',
    border: '#DCE4F0',
    hairline: 'rgba(15, 23, 42, 0.08)',
    headerBg: 'rgba(250, 251, 253, 0.9)',
    heroGradient: 'linear-gradient(135deg, #EEF3FB 0%, #FAFBFD 56%, #FFFFFF 100%)',
    heroMesh:
      'radial-gradient(620px circle at 12% 10%, rgba(30, 58, 138, 0.1), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(37, 99, 235, 0.08), transparent 60%)',
    cardShadow: '0 10px 28px -18px rgba(15, 23, 42, 0.2), 0 1px 2px rgba(15, 23, 42, 0.04)',
    cardShadowHover: '0 22px 42px -22px rgba(30, 58, 138, 0.24), 0 4px 12px rgba(15, 23, 42, 0.06)',
  },
  default: {
    themeMode: 'light',
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceTinted: '#EEF2FF',
    surfaceAlt: '#EEF2FF',
    primary: '#4338CA',
    primaryDark: '#312E81',
    soft: '#E0E7FF',
    ink: '#0F172A',
    muted: '#475569',
    accent: '#059669',
    border: '#E2E8F0',
    hairline: 'rgba(15, 23, 42, 0.08)',
    headerBg: 'rgba(248, 250, 252, 0.88)',
    heroGradient: 'linear-gradient(135deg, #EEF2FF 0%, #F8FAFC 58%, #FFFFFF 100%)',
    heroMesh:
      'radial-gradient(620px circle at 12% 10%, rgba(67, 56, 202, 0.1), transparent 60%), radial-gradient(500px circle at 88% 18%, rgba(5, 150, 105, 0.08), transparent 60%)',
    cardShadow: '0 10px 28px -18px rgba(15, 23, 42, 0.2), 0 1px 2px rgba(15, 23, 42, 0.04)',
    cardShadowHover: '0 22px 42px -22px rgba(67, 56, 202, 0.24), 0 4px 12px rgba(15, 23, 42, 0.06)',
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
      palette.bg = '#090F1D';
      palette.surface = '#131D31';
      palette.surfaceElevated = '#1A2742';
      palette.surfaceTinted = '#142238';
      palette.surfaceAlt = '#0F1829';
      palette.ink = '#F8FAFC';
      palette.muted = '#94A3B8';
      palette.border = '#27354F';
      palette.hairline = 'rgba(248, 250, 252, 0.1)';
      palette.headerBg = 'rgba(9, 15, 29, 0.88)';
      palette.heroGradient = 'linear-gradient(135deg, #0E172A 0%, #090F1D 62%, #111C2E 100%)';
      palette.heroMesh =
        'radial-gradient(620px circle at 12% 10%, rgba(56, 189, 248, 0.14), transparent 60%), radial-gradient(520px circle at 88% 18%, rgba(16, 185, 129, 0.1), transparent 60%)';
      palette.cardShadow = '0 14px 32px -18px rgba(0, 0, 0, 0.65), 0 1px 0 rgba(255, 255, 255, 0.04)';
      palette.cardShadowHover = '0 24px 48px -20px rgba(0, 0, 0, 0.72), 0 4px 14px rgba(0, 0, 0, 0.45)';
      overrideReason = 'dark_mode';
    } else if (/\b(?:light\s*mode|minimal\s*white|clean\s*light|minimal)\b/i.test(lower)) {
      themeMode = 'light';
      palette.bg = '#FFFFFF';
      palette.surface = '#FFFFFF';
      palette.surfaceElevated = '#FFFFFF';
      palette.surfaceTinted = '#F6F8FA';
      palette.surfaceAlt = '#F8FAFC';
      palette.ink = '#0F172A';
      palette.muted = '#475569';
      palette.border = '#E2E8F0';
      palette.hairline = 'rgba(15, 23, 42, 0.08)';
      palette.headerBg = 'rgba(255, 255, 255, 0.9)';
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
        palette.surfaceTinted = '#EEF3FB';
        palette.surfaceAlt = '#EFF6FF';
        palette.heroGradient = 'linear-gradient(135deg, #EEF3FB 0%, #F8FAFC 60%, #FFFFFF 100%)';
        palette.heroMesh =
          'radial-gradient(620px circle at 12% 10%, rgba(30, 58, 138, 0.12), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(37, 99, 235, 0.09), transparent 60%)';
      }
      overrideReason = 'navy_blue';
    } else if (/\b(?:royal\s*blue|sky\s*blue|slate\s*blue|\bblue\b)\b/i.test(lower)) {
      palette.primary = '#1D4ED8';
      palette.primaryDark = '#1E40AF';
      palette.soft = themeMode === 'dark' ? '#1E3A8A' : '#DBEAFE';
      palette.accent = '#2563EB';
      if (themeMode === 'light') {
        palette.surfaceTinted = '#EFF6FF';
        palette.surfaceAlt = '#EFF6FF';
        palette.heroGradient = 'linear-gradient(135deg, #EFF6FF 0%, #F8FAFC 60%, #FFFFFF 100%)';
        palette.heroMesh =
          'radial-gradient(620px circle at 12% 10%, rgba(29, 78, 216, 0.12), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(37, 99, 235, 0.09), transparent 60%)';
      }
      overrideReason = 'blue';
    } else if (/\b(?:emerald|forest|mint|sage|\bgreen\b)\b/i.test(lower)) {
      palette.primary = '#047857';
      palette.primaryDark = '#065F46';
      palette.soft = themeMode === 'dark' ? '#064E3B' : '#D1FAE5';
      palette.accent = '#10B981';
      if (themeMode === 'light') {
        palette.surfaceTinted = '#ECFDF5';
        palette.surfaceAlt = '#ECFDF5';
        palette.heroGradient = 'linear-gradient(135deg, #ECFDF5 0%, #F8FAFC 60%, #FFFFFF 100%)';
        palette.heroMesh =
          'radial-gradient(620px circle at 12% 10%, rgba(4, 120, 87, 0.12), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(16, 185, 129, 0.09), transparent 60%)';
      }
      overrideReason = 'green';
    } else if (/\b(?:purple|violet|indigo)\b/i.test(lower)) {
      palette.primary = '#6D28D9';
      palette.primaryDark = '#4C1D95';
      palette.soft = themeMode === 'dark' ? '#3B0764' : '#EDE9FE';
      palette.accent = '#7C3AED';
      if (themeMode === 'light') {
        palette.surfaceTinted = '#F5F3FF';
        palette.surfaceAlt = '#F5F3FF';
        palette.heroGradient = 'linear-gradient(135deg, #F5F3FF 0%, #F8FAFC 60%, #FFFFFF 100%)';
        palette.heroMesh =
          'radial-gradient(620px circle at 12% 10%, rgba(109, 40, 217, 0.12), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(124, 58, 237, 0.09), transparent 60%)';
      }
      overrideReason = 'purple';
    } else if (/\b(?:warm\s*gold|rose\s*gold|gold|amber)\b/i.test(lower)) {
      palette.primary = '#B45309';
      palette.primaryDark = '#78350F';
      palette.soft = themeMode === 'dark' ? '#451A03' : '#FEF3C7';
      palette.accent = '#D97706';
      if (themeMode === 'light') {
        palette.surfaceTinted = '#FFFBEB';
        palette.surfaceAlt = '#FFFBEB';
        palette.heroGradient = 'linear-gradient(135deg, #FFFBEB 0%, #FDFBF7 60%, #FFFFFF 100%)';
        palette.heroMesh =
          'radial-gradient(620px circle at 12% 10%, rgba(180, 83, 9, 0.12), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(217, 119, 6, 0.1), transparent 60%)';
      }
      overrideReason = 'gold';
    } else if (/\b(?:medical\s*teal|dark\s*teal|turquoise|\bteal\b)\b/i.test(lower)) {
      palette.primary = '#0F766E';
      palette.primaryDark = '#0B534D';
      palette.soft = themeMode === 'dark' ? '#134E4A' : '#CCFBF1';
      palette.accent = '#D97706';
      if (themeMode === 'light') {
        palette.surfaceTinted = '#EDF7F5';
        palette.surfaceAlt = '#F0FDFA';
        palette.heroGradient = 'linear-gradient(135deg, #EDF7F5 0%, #F8FBFA 60%, #FFFFFF 100%)';
        palette.heroMesh =
          'radial-gradient(620px circle at 12% 10%, rgba(15, 118, 110, 0.11), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(217, 119, 6, 0.08), transparent 60%)';
      }
      overrideReason = 'teal';
    } else if (/\b(?:burgundy|crimson|maroon|\bred\b)\b/i.test(lower)) {
      palette.primary = '#9F1239';
      palette.primaryDark = '#881337';
      palette.soft = themeMode === 'dark' ? '#4C0519' : '#FFE4E6';
      palette.accent = '#E11D48';
      if (themeMode === 'light') {
        palette.surfaceTinted = '#FFF1F2';
        palette.surfaceAlt = '#FFF1F2';
        palette.heroGradient = 'linear-gradient(135deg, #FFF1F2 0%, #FDFBF7 60%, #FFFFFF 100%)';
        palette.heroMesh =
          'radial-gradient(620px circle at 12% 10%, rgba(159, 18, 57, 0.11), transparent 62%), radial-gradient(500px circle at 88% 18%, rgba(225, 29, 72, 0.08), transparent 60%)';
      }
      overrideReason = 'burgundy';
    }
  }

  return { palette, themeMode, overrideReason };
}

/**
 * STAGE 1 — Aditi (`prod-ux`): 2026 Boutique UX & Visual Design Architect.
 * Produces structured `uxSpec` with deliberate editorial typography pairings,
 * layered surface tokens, dynamic client color/theme overrides, and a 10-section
 * conversion architecture (including Meet the Leader & 3-Step Visit Journey).
 */
export function runAditiUxBlueprint({
  deal,
  clientBrief = null,
  revisionNotes = [],
  dealEvents = [],
  serviceId = null,
  styleOverride = null,
}) {
  const businessName = sanitizeClientCopy(clientBrief?.business_name || deal?.clientName || 'Your Business');
  const niche = sanitizeStudioNiche(deal?.niche || 'Local Business Services');
  const industryKey = detectIndustryKey(niche, businessName);
  const basePalette = INDUSTRY_PALETTES[industryKey] || INDUSTRY_PALETTES.default;
  const typography = INDUSTRY_TYPOGRAPHY[industryKey] || INDUSTRY_TYPOGRAPHY.default;
  const designDna = selectDesignDna({
    serviceId: serviceId || clientBrief?.service_id || deal?.serviceId || null,
    niche: `${niche} ${clientBrief?.style_preference || ''}`.trim(),
    styleOverride: styleOverride || clientBrief?.design_dna_id || clientBrief?.style_override || null,
  });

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
      { value: '100%', label: 'Authentic Salon Products' },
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

  const secondaryCtaByIndustry = {
    dental_medical: 'Explore Treatments & Prices',
    salon_spa: 'Explore Services & Prices',
    gym_fitness: 'Explore Programs & Batches',
    restaurant_cafe: 'Explore Menu & Highlights',
    legal_consulting: 'Explore Advisory Services',
    default: 'Explore Services & Prices',
  };

  const leaderNavLabelByIndustry = {
    dental_medical: 'Doctor',
    salon_spa: 'Stylists',
    gym_fitness: 'Coaches',
    restaurant_cafe: 'Chef',
    legal_consulting: 'Lead Advisor',
    default: 'Team',
  };

  return {
    agentId: 'prod-ux',
    agentName: 'Aditi',
    industryKey,
    themeMode,
    overrideReason,
    designDna,
    palette,
    typography: { ...typography },
    sectionOrder: [
      'header',
      'hero',
      'services',
      'leader',
      'journey',
      'about',
      'booking',
      'testimonials',
      'faq',
      'footer',
    ],
    trustStats: trustStatsByIndustry[industryKey] || trustStatsByIndustry.default,
    ctaLabel: ctaByIndustry[industryKey] || ctaByIndustry.default,
    secondaryCtaLabel: secondaryCtaByIndustry[industryKey] || secondaryCtaByIndustry.default,
    leaderNavLabel: leaderNavLabelByIndustry[industryKey] || leaderNavLabelByIndustry.default,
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
      description: 'Precision orthodontic alignment options planned for teens and adults with minimal discomfort.',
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
      description: 'Bespoke cuts, blowouts, and restorative scalp care shaped around your face structure and hair texture.',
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
    {
      title: 'Keratin & Botanical Hair Spa',
      description: 'Deep moisture repair and frizz-control treatments that restore shine without harsh chemicals.',
      tag: 'Hair Care',
      iconKey: 'check',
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
    {
      title: 'Mobility & Injury Recovery',
      description: 'Guided joint-health, core stability, and posture sessions that keep your training sustainable.',
      tag: 'Recovery',
      iconKey: 'heart',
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
    {
      title: 'Artisan Bakes & Desserts',
      description: 'Small-batch pastries, warm desserts, and celebratory cakes baked fresh every morning.',
      tag: 'Freshly Baked',
      iconKey: 'shield',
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
    {
      title: 'Regulatory Audits & Representation',
      description: 'Prepared notice responses, reconciliation reviews, and clear documentation for peace of mind.',
      tag: 'Specialist',
      iconKey: 'heart',
    },
  ],
  default: [
    {
      title: 'Core Consultation & Assessment',
      description: 'Clear upfront diagnosis, transparent scope, and practical recommendations from our specialists.',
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
    {
      title: 'Custom Packages & Maintenance',
      description: 'Flexible multi-visit plans with clear upfront estimates and dedicated coordinator support.',
      tag: 'Best Value',
      iconKey: 'check',
    },
  ],
};

function formatInrPrice(value) {
  const num = Number(String(value || '').replace(/[^\d]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  const s = String(Math.round(num));
  if (s.length <= 3) return `₹${s}`;
  const lastThree = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest},${lastThree}`;
}

function parseServiceTitleAndPrice(raw) {
  const cleaned = sanitizeStudioField(raw, 90);
  if (!cleaned) return { title: '', priceBadge: null, priceValue: null };

  // Matches: "Root Canal (₹3500)", "Whitening - Rs. 4,000", "Implants ₹18000", "Consultation (INR 500)"
  const pricePattern =
    /(?:\s*[\(\[\-–—:]\s*|\s+)(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)(?:\s*\+?\s*\/-|\s*onwards|\s*\+)?\s*[\)\]]?$/i;
  const match = cleaned.match(pricePattern);
  if (!match) {
    return { title: cleaned, priceBadge: null, priceValue: null };
  }

  const numeric = Number(match[1].replace(/,/g, ''));
  const title = cleaned
    .slice(0, match.index)
    .replace(/[\s\-–—:(]+$/, '')
    .trim();
  const formatted = formatInrPrice(numeric);
  return {
    title: title || cleaned,
    priceBadge: formatted,
    priceValue: Number.isFinite(numeric) && numeric > 0 ? numeric : null,
  };
}

function extractCleanLocality(address) {
  const clean = sanitizeStudioField(address || '', 160);
  if (!clean) return '';
  const parts = clean
    .split(',')
    .map((p) => p.replace(/\b\d{6}\b/g, '').trim())
    .filter(
      (p) =>
        p.length >= 3 &&
        !/^(?:shop|flat|office|plot|floor|wing|sector|building|bldg|no\.?)\b/i.test(p) &&
        !/^(?:near|opp\.?|opposite|behind|beside|above|below)\b/i.test(p),
    );
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  return parts.slice(-2).join(', ');
}

function stripAiCliches(text) {
  return String(text || '')
    .replace(/\binnovative\s+solutions?\b/gi, 'practical care')
    .replace(/\btailored\s+solutions?\b/gi, 'personalized plans')
    .replace(/\btailored\s+to\s+your\s+(?:exact\s+)?needs\b/gi, 'planned around your comfort and schedule')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildServiceDescription(title, businessName, industryKey) {
  const lower = title.toLowerCase();
  if (/braces|aligner|ortho/.test(lower)) {
    return `Precision ${title} options at ${businessName} planned for comfortable, predictable smile alignment and clear progress milestones.`;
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
    return `Specialized ${title} performed at ${businessName} with modern equipment, strict sterilization, and clear step-by-step guidance.`;
  }
  if (industryKey === 'salon_spa') {
    return `Signature ${title} at ${businessName} using authentic products and attentive one-on-one styling for lasting results.`;
  }
  if (industryKey === 'gym_fitness') {
    return `Structured ${title} programs at ${businessName} guided by certified trainers to help you reach measurable milestones.`;
  }
  return `Dedicated ${title} delivered by the ${businessName} team with upfront pricing, clear timelines, and effortless WhatsApp scheduling.`;
}

function buildFeaturedHighlights(industryKey, priceBadge) {
  if (industryKey === 'dental_medical') {
    return [
      priceBadge ? `Transparent estimate starting ${priceBadge}` : 'Clear diagnosis & upfront cost estimate',
      'Gentle chairside care with strict multi-stage sterilization',
    ];
  }
  if (industryKey === 'salon_spa') {
    return [
      priceBadge ? `Clear studio pricing starting ${priceBadge}` : 'Complimentary 5-minute consultation before styling',
      'Authentic dermatologically safe salon products',
    ];
  }
  if (industryKey === 'gym_fitness') {
    return [
      priceBadge ? `Transparent coaching plans from ${priceBadge}` : 'Includes movement screening & custom roadmap',
      'Certified floor coaches tracking form & weekly milestones',
    ];
  }
  if (industryKey === 'restaurant_cafe') {
    return [
      priceBadge ? `Signature dining options from ${priceBadge}` : 'Prepared fresh to order in small batches daily',
      'Instant WhatsApp table confirmation with zero third-party fees',
    ];
  }
  if (industryKey === 'legal_consulting') {
    return [
      priceBadge ? `Fixed-scope advisory starting ${priceBadge}` : 'Written scope, checklist, and clear fee schedule upfront',
      'Confidential partner review with punctual statutory filings',
    ];
  }
  return [
    priceBadge ? `Transparent upfront pricing from ${priceBadge}` : 'Clear written scope & timeline before work begins',
    'Direct WhatsApp coordination with zero wait times',
  ];
}

function buildMonogramFromName(name, fallback = 'LC') {
  const cleaned = String(name || '')
    .replace(/^(?:dr\.?|adv\.?|ca\.?|mr\.?|ms\.?|mrs\.?|prof\.?)\s+/i, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1 && words[0].length >= 2) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return fallback;
}

function buildLeaderProfile({ industryKey, businessName, ownerName, ownerQual, locality }) {
  const placeSuffix = locality ? ` in ${locality}` : '';
  const hasNamedLeader = Boolean(ownerName);

  const byIndustry = {
    dental_medical: {
      eyebrow: hasNamedLeader ? 'Meet Your Lead Doctor' : 'Meet Your Clinical Team',
      fallbackName: 'Lead Specialist & Clinical Team',
      fallbackQual: 'Gentle, Modern Family Dental Care',
      quote: hasNamedLeader
        ? `Every patient deserves unhurried listening, a clear explanation before any treatment starts, and gentle care that puts the whole family at ease.`
        : `At ${businessName}${placeSuffix}, every appointment begins with listening carefully, showing clear options, and prioritizing comfort at every step.`,
      promises: [
        'Unhurried 1-on-1 Consultation',
        'Multi-Stage Sterilization Protocol',
        'Clear Upfront Treatment Estimates',
      ],
    },
    salon_spa: {
      eyebrow: hasNamedLeader ? 'Meet Our Studio Director' : 'Meet Our Senior Stylists',
      fallbackName: 'Lead Stylist & Wellness Team',
      fallbackQual: 'Bespoke Hair, Skin & Bridal Specialists',
      quote: hasNamedLeader
        ? `Great styling never feels rushed—we listen to your routine, protect your hair and skin health, and craft a finish that feels unmistakably yours.`
        : `Our studio team at ${businessName}${placeSuffix} blends calm hospitality with trained artistry and authentic products for every guest.`,
      promises: [
        'Pre-Service Style Consultation',
        'Authentic Dermatologically Safe Brands',
        'Unhurried Private Studio Seating',
      ],
    },
    gym_fitness: {
      eyebrow: hasNamedLeader ? 'Meet Your Head Coach' : 'Meet Your Coaching Team',
      fallbackName: 'Head Coach & Training Team',
      fallbackQual: 'Certified Strength & Transformation Coaches',
      quote: hasNamedLeader
        ? `Real transformation comes from smart form, realistic Indian nutrition, and steady weekly accountability—never shortcuts or crowded guesswork.`
        : `At ${businessName}${placeSuffix}, our certified coaches guide every rep, track your progression, and build habits that last.`,
      promises: [
        'Form-First Certified Coaching',
        'Practical Indian Meal Guidance',
        'Weekly Measurable Progress Checks',
      ],
    },
    restaurant_cafe: {
      eyebrow: hasNamedLeader ? 'From Our Founder & Kitchen' : 'From Our Kitchen Team',
      fallbackName: 'Head Chef & Hospitality Team',
      fallbackQual: 'Fresh Small-Batch Kitchen & Dining',
      quote: hasNamedLeader
        ? `We cook every dish the way we would serve family at home—honest seasonal ingredients, balanced house spices, and warm unhurried hospitality.`
        : `Every table at ${businessName}${placeSuffix} is welcomed with freshly prepared dishes, attentive service, and comfortable family seating.`,
      promises: [
        'Cooked Fresh in Small Batches',
        'Strict Daily Kitchen Hygiene',
        'Zero-Fee Direct Table Booking',
      ],
    },
    legal_consulting: {
      eyebrow: hasNamedLeader ? 'Meet Your Lead Advisor' : 'Meet Our Advisory Partners',
      fallbackName: 'Senior Advisory & Compliance Team',
      fallbackQual: 'Transparent Legal, Tax & Business Counsel',
      quote: hasNamedLeader
        ? `Founders and families deserve straight answers without jargon—clear checklists, fixed timelines, and proactive compliance before deadlines arrive.`
        : `Our advisors at ${businessName}${placeSuffix} focus on dependable statutory compliance, clear written scope, and strict confidentiality.`,
      promises: [
        'Plain-Language Written Scope',
        'Strict Client Confidentiality',
        'Proactive Deadline Tracking',
      ],
    },
    default: {
      eyebrow: hasNamedLeader ? 'Meet the Founder' : 'Meet Our Specialist Team',
      fallbackName: 'Lead Specialist & Service Team',
      fallbackQual: `Trusted Local Professionals${placeSuffix}`,
      quote: hasNamedLeader
        ? `Our reputation is built one client at a time—honest advice upfront, punctual execution, and responsive support long after your visit.`
        : `At ${businessName}${placeSuffix}, our specialists focus on clear communication, dependable quality, and respectful, on-time service.`,
      promises: [
        'Upfront Scope & Clear Estimates',
        'Punctual, Respectful Execution',
        'Direct WhatsApp Coordinator Desk',
      ],
    },
  };

  const cfg = byIndustry[industryKey] || byIndustry.default;
  const displayName = hasNamedLeader ? ownerName : cfg.fallbackName;
  const displayQual = hasNamedLeader ? ownerQual || cfg.fallbackQual : cfg.fallbackQual;

  return {
    hasNamedLeader,
    eyebrow: cfg.eyebrow,
    name: displayName,
    qualification: displayQual,
    monogram: buildMonogramFromName(hasNamedLeader ? ownerName : businessName, 'BS'),
    quote: cfg.quote,
    promises: cfg.promises,
  };
}

function buildVisitJourney({ industryKey, businessName, timings }) {
  const timingNote = timings ? ` Open ${timings}.` : '';
  const journeys = {
    dental_medical: [
      {
        step: '01',
        title: 'Pick Treatment & Time',
        desc: `Choose your dental treatment and preferred slot below—morning, afternoon, or evening.${timingNote}`,
      },
      {
        step: '02',
        title: 'Instant WhatsApp Confirmation',
        desc: `Receive quick slot confirmation and Google Maps directions straight from ${businessName}'s front desk.`,
      },
      {
        step: '03',
        title: 'Calm, Zero-Wait Consultation',
        desc: 'Walk into your reserved chair for clear diagnosis, upfront estimates, and gentle modern care.',
      },
    ],
    salon_spa: [
      {
        step: '01',
        title: 'Choose Service & Slot',
        desc: `Select your hair, skin, bridal, or spa ritual and pick a convenient time.${timingNote}`,
      },
      {
        step: '02',
        title: 'Instant WhatsApp Lock-In',
        desc: `Our studio desk confirms your preferred stylist and appointment window within minutes.`,
      },
      {
        step: '03',
        title: 'Relaxed Studio Experience',
        desc: 'Enjoy a brief personal consultation, authentic products, and an unhurried finish.',
      },
    ],
    gym_fitness: [
      {
        step: '01',
        title: 'Pick Your Training Goal',
        desc: `Select strength, fat-loss, personal coaching, or a group batch and choose a trial slot.${timingNote}`,
      },
      {
        step: '02',
        title: 'Quick Coach Confirmation',
        desc: `Get instant WhatsApp confirmation with your intro batch timing and coach details.`,
      },
      {
        step: '03',
        title: 'Guided Floor Assessment',
        desc: 'Start with a movement check, tailored workout plan, and practical weekly milestones.',
      },
    ],
    restaurant_cafe: [
      {
        step: '01',
        title: 'Select Date & Party Size',
        desc: `Pick your dining time and note any celebration or seating preference.${timingNote}`,
      },
      {
        step: '02',
        title: 'Direct WhatsApp Confirm',
        desc: `Our host desk locks in your table directly with zero aggregator waitlists or fees.`,
      },
      {
        step: '03',
        title: 'Walk In to Your Ready Table',
        desc: 'Enjoy freshly plated dishes, warm hospitality, and relaxed time with family or friends.',
      },
    ],
    legal_consulting: [
      {
        step: '01',
        title: 'Share Your Advisory Topic',
        desc: `Pick registration, tax, contracts, or retainer support and select an office or call slot.${timingNote}`,
      },
      {
        step: '02',
        title: 'Checklist on WhatsApp',
        desc: 'Receive slot confirmation plus a concise document checklist so your meeting is productive.',
      },
      {
        step: '03',
        title: 'Clear Action Plan & Scope',
        desc: 'Walk away with straight answers, fixed timelines, and transparent fee visibility.',
      },
    ],
    default: [
      {
        step: '01',
        title: 'Select Service & Preferred Slot',
        desc: `Pick what you need and choose a convenient date and time window below.${timingNote}`,
      },
      {
        step: '02',
        title: 'Fast WhatsApp Confirmation',
        desc: `Our desk confirms your slot promptly and shares any helpful details beforehand.`,
      },
      {
        step: '03',
        title: 'Dependable, Zero-Stress Visit',
        desc: `Experience clear communication, upfront estimates, and attentive care at ${businessName}.`,
      },
    ],
  };

  return journeys[industryKey] || journeys.default;
}

/**
 * STAGE 2 — Meera (`sales-copywriter`): 2026 Boutique Conversion Copy Engine.
 * Produces specific, plain-spoken local-business `copySpec` strictly from `clientBrief`
 * and `revisionNotes` — including clean INR price badges, locality context, non-hallucinated
 * `leaderProfile`, and a 3-step `visitJourney` with ZERO raw email or placeholder leakage.
 */
export function runMeeraCopyEngine({ deal, clientBrief = null, revisionNotes = [], uxSpec, maxServices = 6 }) {
  const safeDeal = sanitizeDealForStudio(deal);
  const safeBrief = sanitizeBriefForStudio(clientBrief);
  const businessName = sanitizeStudioField(safeBrief?.business_name || safeDeal?.clientName || 'Your Business', 100) || 'Your Business';
  const niche = sanitizeStudioNiche(safeDeal?.niche || 'Local Business Services');
  const industryKey = uxSpec?.industryKey || detectIndustryKey(niche, businessName);
  const timings = sanitizeStudioField(safeBrief?.business_timings || '', 120);
  const address = resolveBriefAddress(safeBrief) || '';
  const locality = extractCleanLocality(address);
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
  const mergedServiceRaw = dedupeStrings([...briefServices, ...revisionServices]).filter((s) =>
    isCleanStudioServiceTitle(s, ownerName),
  );

  const defaults = DEFAULT_SERVICES_BY_INDUSTRY[industryKey] || DEFAULT_SERVICES_BY_INDUSTRY.default;
  const iconCycle = ['spark', 'shield', 'star', 'check', 'heart', 'spark'];
  const tagCycle = ['Most Requested', 'Specialist Choice', 'Popular', 'Trusted Care', 'Custom Plan', 'Recommended'];

  const services = [];
  const usedTitles = new Set();
  const effectiveMaxServices = Math.max(5, Number(maxServices) || 6);

  for (let i = 0; i < mergedServiceRaw.length && services.length < effectiveMaxServices; i += 1) {
    const parsed = parseServiceTitleAndPrice(mergedServiceRaw[i]);
    if (!parsed.title || !isCleanStudioServiceTitle(parsed.title, ownerName)) continue;
    const key = parsed.title.toLowerCase();
    if (usedTitles.has(key)) continue;
    usedTitles.add(key);
    const matchingDefault = defaults.find((d) => d.title.toLowerCase().includes(key) || key.includes(d.title.toLowerCase()));
    services.push({
      title: parsed.title,
      description: stripAiCliches(
        matchingDefault ? matchingDefault.description : buildServiceDescription(parsed.title, businessName, industryKey),
      ),
      tag: matchingDefault ? matchingDefault.tag : tagCycle[i % tagCycle.length],
      iconKey: matchingDefault ? matchingDefault.iconKey : iconCycle[i % iconCycle.length],
      priceBadge: parsed.priceBadge,
      priceValue: parsed.priceValue,
      featuredHighlights:
        services.length === 0 ? buildFeaturedHighlights(industryKey, parsed.priceBadge) : [],
    });
  }

  // Always output at least 5 services (1 featured Bento tile + >=4 regular service-card tiles)
  for (const def of defaults) {
    if (services.length >= 5) break;
    const key = def.title.toLowerCase();
    const alreadySimilar = [...usedTitles].some((u) => u.includes(key) || key.includes(u));
    if (!alreadySimilar) {
      usedTitles.add(key);
      services.push({
        ...def,
        description: stripAiCliches(def.description),
        priceBadge: null,
        priceValue: null,
        featuredHighlights:
          services.length === 0 ? buildFeaturedHighlights(industryKey, null) : [],
      });
    }
  }

  // Ensure flagship service always has 2 crisp highlight ticks
  if (services[0] && (!services[0].featuredHighlights || services[0].featuredHighlights.length === 0)) {
    services[0].featuredHighlights = buildFeaturedHighlights(industryKey, services[0].priceBadge);
  }

  const pricedValues = services.map((s) => s.priceValue).filter((v) => Number.isFinite(v) && v > 0);
  const minPrice = pricedValues.length > 0 ? Math.min(...pricedValues) : null;
  const startingPriceBadge = minPrice ? formatInrPrice(minPrice) : null;
  const priceSnippet = startingPriceBadge ? ` Transparent treatments starting ${startingPriceBadge}.` : '';
  const localityIn = locality ? ` in ${locality}` : '';
  const topServiceSummary = services.slice(0, 3).map((s) => s.title).join(', ');

  const leaderProfile = buildLeaderProfile({
    industryKey,
    businessName,
    ownerName,
    ownerQual,
    locality,
  });
  const visitJourney = buildVisitJourney({ industryKey, businessName, timings });

  const copyTemplates = {
    dental_medical: {
      eyebrow: `${niche}${locality ? ` • ${locality}` : ' • Trusted Local Care'}`,
      headline: `Gentle, Modern Care for Confident Smiles at ${businessName}`,
      subheadline: stripAiCliches(
        `Trusted specialists${localityIn} for ${topServiceSummary} with clear upfront guidance and instant WhatsApp slot confirmation.${priceSnippet}${timings ? ` Open ${timings}.` : ''}`,
      ),
      aboutTitle: `Why Families${localityIn} Trust ${businessName}`,
      aboutStory: stripAiCliches(
        `At ${businessName}, every visit starts with listening carefully, explaining your options in plain language, and delivering gentle, hygienic care using modern clinical standards.${ownerSentence}${address ? ` Conveniently located at ${address}.` : ''}`,
      ),
      whyChooseUs: [
        { title: 'Strict Clinical Hygiene', desc: 'Multi-stage sterilization protocols and spotless treatment rooms on every visit.' },
        { title: 'Upfront Transparent Estimates', desc: 'Clear diagnosis, plain-language options, and zero surprise billing before treatment.' },
        { title: 'Gentle Modern Techniques', desc: 'Updated rotary and digital diagnostics designed to minimize chair time and discomfort.' },
        { title: 'Instant WhatsApp Booking', desc: 'Pick your preferred treatment and slot directly from your phone in seconds.' },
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
          a: `Yes. Every consultation includes a clear explanation of your options, expected timelines, and transparent estimates${startingPriceBadge ? ` (treatments starting ${startingPriceBadge})` : ''} before any procedure begins.`,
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
      eyebrow: `${niche}${locality ? ` • ${locality}` : ' • Bespoke Styling & Wellness'}`,
      headline: `Elevated Styling, Skin & Spa Rituals at ${businessName}`,
      subheadline: stripAiCliches(
        `Discover ${topServiceSummary}${localityIn} crafted by senior stylists with authentic products and effortless WhatsApp slot reservation.${priceSnippet}${timings ? ` Open ${timings}.` : ''}`,
      ),
      aboutTitle: `Crafted Around Your Personal Style`,
      aboutStory: stripAiCliches(
        `${businessName} pairs calm studio hospitality with trained specialists who plan every cut, facial, and bridal look around your skin tone, hair health, and schedule.${ownerSentence}${address ? ` Visit our studio at ${address}.` : ''}`,
      ),
      whyChooseUs: [
        { title: 'Senior Trained Stylists', desc: 'Personal consultations before every service so the finish fits you naturally.' },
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
        { q: 'Do you offer custom packages for events?', a: 'Absolutely—select your service in the booking form and add a note for bridal or group packages.' },
        { q: `Where is ${businessName} located?`, a: address ? `Find us at ${address}.` : 'Send us a quick message from the booking section for exact directions and parking details.' },
      ],
    },
    gym_fitness: {
      eyebrow: `${niche}${locality ? ` • ${locality}` : ' • Performance & Coaching'}`,
      headline: `Train Smarter & Build Lasting Strength at ${businessName}`,
      subheadline: stripAiCliches(
        `Dedicated coaching${localityIn} across ${topServiceSummary} with structured progression, commercial equipment, and instant WhatsApp trial booking.${priceSnippet}${timings ? ` Open ${timings}.` : ''}`,
      ),
      aboutTitle: `Built for Real, Sustainable Results`,
      aboutStory: stripAiCliches(
        `${businessName} combines commercial-grade training zones with attentive coaches who track your form, recovery, and weekly milestones so you stay consistent.${ownerSentence}${address ? ` Train with us at ${address}.` : ''}`,
      ),
      whyChooseUs: [
        { title: 'Certified Coaches on Floor', desc: 'Form guidance and progressive plans built for beginners and athletes alike.' },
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
      eyebrow: `${niche}${locality ? ` • ${locality}` : ' • Fresh Kitchen & Warm Hospitality'}`,
      headline: `Handcrafted Flavors & Memorable Gatherings at ${businessName}`,
      subheadline: stripAiCliches(
        `Enjoy ${topServiceSummary}${localityIn} prepared fresh daily with welcoming ambiance and effortless WhatsApp table booking.${priceSnippet}${timings ? ` Open ${timings}.` : ''}`,
      ),
      aboutTitle: `Fresh Ingredients, Unhurried Hospitality`,
      aboutStory: stripAiCliches(
        `Every dish at ${businessName} is cooked in small batches using fresh local ingredients and balanced spices—whether you are dropping in for coffee or celebrating with family.${ownerSentence}${address ? ` Dine with us at ${address}.` : ''}`,
      ),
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
      eyebrow: `${niche}${locality ? ` • ${locality}` : ' • Reliable Advisory'}`,
      headline: `Clear, Dependable ${niche} Counsel at ${businessName}`,
      subheadline: stripAiCliches(
        `Partner with experienced advisors${localityIn} for ${topServiceSummary}—delivering timely compliance, clear fee structures, and direct WhatsApp consultation booking.${priceSnippet}${timings ? ` Office hours: ${timings}.` : ''}`,
      ),
      aboutTitle: `Precision Advisory Built on Trust`,
      aboutStory: stripAiCliches(
        `${businessName} helps business owners, families, and growing enterprises navigate regulatory and commercial decisions with clarity, strict confidentiality, and dependable turnaround.${ownerSentence}${address ? ` Office located at ${address}.` : ''}`,
      ),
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
      eyebrow: `${niche}${locality ? ` • ${locality}` : ' • Trusted Local Specialists'}`,
      headline: `Dependable, Modern ${niche} at ${businessName}`,
      subheadline: stripAiCliches(
        `Explore ${topServiceSummary}${localityIn} delivered with clear communication, consistent quality, and instant WhatsApp appointment booking.${priceSnippet}${timings ? ` Open ${timings}.` : ''}`,
      ),
      aboutTitle: `Why Clients${localityIn} Choose ${businessName}`,
      aboutStory: stripAiCliches(
        `${businessName} is committed to straightforward service, transparent estimates, and responsive customer care built around your schedule.${ownerSentence}${address ? ` Serving clients from ${address}.` : ''}`,
      ),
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
    locality,
    startingPriceBadge,
    eyebrow: tpl.eyebrow,
    headline: tpl.headline,
    subheadline: tpl.subheadline,
    primaryCta: uxSpec?.ctaLabel || 'Book via WhatsApp',
    secondaryCta: uxSpec?.secondaryCtaLabel || 'Explore Services & Prices',
    trustMetrics: uxSpec?.trustStats || [
      { value: '500+', label: 'Happy Clients' },
      { value: '4.9 ★', label: 'Verified Rating' },
      { value: 'Fast Reply', label: 'WhatsApp Desk' },
    ],
    services,
    leaderProfile,
    visitJourney,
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

function renderHeroCrestSvg(industryKey) {
  switch (industryKey) {
    case 'dental_medical':
      return `<svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true"><rect x="2" y="2" width="52" height="52" rx="16" fill="var(--surface-tinted)" stroke="var(--border)" stroke-width="1.5"/><circle cx="28" cy="28" r="18" stroke="var(--primary)" stroke-opacity="0.22" stroke-width="1.5" stroke-dasharray="3 3"/><path d="M28 16c-5.2 0-9 3.6-9 8.6 0 3.2 1.3 5.7 2.2 9.2.7 2.8 1.6 6.2 3.2 6.2 1.3 0 1.8-2.6 2.6-5.2.3-.9.7-1.4 1-1.4s.7.5 1 1.4c.8 2.6 1.3 5.2 2.6 5.2 1.6 0 2.5-3.4 3.2-6.2.9-3.5 2.2-6 2.2-9.2 0-5-3.8-8.6-9-8.6Z" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round"/><path d="M24 23.5c1.1-.9 2.5-1.3 4-1.3" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>`;
    case 'salon_spa':
      return `<svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true"><rect x="2" y="2" width="52" height="52" rx="16" fill="var(--surface-tinted)" stroke="var(--border)" stroke-width="1.5"/><circle cx="28" cy="28" r="17" stroke="var(--accent)" stroke-opacity="0.35" stroke-width="1.5"/><path d="M28 14c3.5 5.2 7 9.6 7 15.2a7 7 0 1 1-14 0C21 23.6 24.5 19.2 28 14Z" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round"/><path d="M28 21v14m-4.5-6.5L28 33l4.5-4.5" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    case 'gym_fitness':
      return `<svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true"><rect x="2" y="2" width="52" height="52" rx="16" fill="var(--surface-tinted)" stroke="var(--border)" stroke-width="1.5"/><path d="M16 24v8m4-11v14m16-14v14m4-11v8M20 28h16" stroke="var(--primary)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="28" cy="28" r="19" stroke="var(--accent)" stroke-opacity="0.24" stroke-width="1.5" stroke-dasharray="4 4"/></svg>`;
    case 'restaurant_cafe':
      return `<svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true"><rect x="2" y="2" width="52" height="52" rx="16" fill="var(--surface-tinted)" stroke="var(--border)" stroke-width="1.5"/><path d="M17 31h22a11 11 0 0 1-22 0Z" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round"/><path d="M14 31h28M23 24c0-2.5 2-2.5 2-5m5 5c0-2.5 2-2.5 2-5" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>`;
    case 'legal_consulting':
      return `<svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true"><rect x="2" y="2" width="52" height="52" rx="16" fill="var(--surface-tinted)" stroke="var(--border)" stroke-width="1.5"/><path d="M28 16v24m-9 0h18M19 21h18l-4 9h-10l-4-9Z" stroke="var(--primary)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="28" cy="16" r="2.5" fill="var(--accent)"/></svg>`;
    default:
      return `<svg width="56" height="56" viewBox="0 0 56 56" fill="none" aria-hidden="true"><rect x="2" y="2" width="52" height="52" rx="16" fill="var(--surface-tinted)" stroke="var(--border)" stroke-width="1.5"/><path d="M28 15l3.6 9.4L41 28l-9.4 3.6L28 41l-3.6-9.4L15 28l9.4-3.6L28 15Z" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round"/><circle cx="28" cy="28" r="3" fill="var(--accent)"/></svg>`;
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
 * Full single-file 2026 Boutique Agency HTML5 website builder with 10 cohesive sections:
 * frosted-glass header, editorial radial-mesh split hero, asymmetric 2026 Bento services grid
 * with price badges & filter bar, Meet the Leader spotlight, 3-step visit journey, trust pillars,
 * interactive WhatsApp booking desk, testimonials, accessible FAQ accordion, multi-column footer,
 * Indian mobile-first sticky bottom action bar, and reduced-motion-safe scroll reveal.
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
  const address = resolveBriefAddress(clientBrief) || '';
  const locality = sanitizeStudioField(copySpec.locality || '', 90);
  const clientMedia = resolveClientMediaPack(clientBrief);
  const mapsUrl = clientMedia.mapUrl;
  const brandMarkHtml = renderBrandMarkHtml(clientMedia.logoUrl, monogram, safeBusinessName);

  const defaultWaText = encodeURIComponent(
    `Hello ${rawBusinessName}, I would like to book an appointment.`,
  );
  const directWaHref = verifiedWaDigits
    ? `https://wa.me/${verifiedWaDigits}?text=${defaultWaText}`
    : '#booking';
  const directCallHref = verifiedWaDigits ? `tel:+${verifiedWaDigits}` : '#booking';

  const palette = uxSpec.palette;
  const typography = uxSpec.typography || INDUSTRY_TYPOGRAPHY.default;
  const leaderNavLabel = escapeHtml(uxSpec.leaderNavLabel || 'Team');
  const year = new Date().getFullYear();

  const wantsPricing = Boolean(
    Array.isArray(clientBrief?.special_requests) &&
      clientBrief.special_requests.some((r) => /pricing|package|tariff|fee/i.test(String(r))),
  );

  const hasAnyPricedService = Array.isArray(copySpec.services)
    ? copySpec.services.some((s) => Boolean(s.priceBadge))
    : false;

  const servicesSectionTitleByIndustry = {
    dental_medical: `Treatments & Transparent Care at ${rawBusinessName}`,
    salon_spa: `Signature Hair, Skin & Spa Rituals`,
    gym_fitness: `Training Programs & Guided Coaching`,
    restaurant_cafe: `Kitchen Highlights & Dining Experiences`,
    legal_consulting: `Core Advisory & Compliance Practice`,
    default: `Featured Services at ${rawBusinessName}`,
  };
  const servicesSectionTitle = escapeHtml(
    servicesSectionTitleByIndustry[uxSpec.industryKey] || servicesSectionTitleByIndustry.default,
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
      opacity: 0.04;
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

  const serviceFilterBarHtml = hasAnyPricedService
    ? `        <div class="service-filters" role="group" aria-label="Filter services">
          <button type="button" class="filter-pill is-active" data-filter="all" aria-pressed="true">All Services</button>
          <button type="button" class="filter-pill" data-filter="popular" aria-pressed="false">Most Popular</button>
          <button type="button" class="filter-pill" data-filter="priced" aria-pressed="false">With Pricing</button>
        </div>`
    : `        <div class="service-filters" role="group" aria-label="Filter services">
          <button type="button" class="filter-pill is-active" data-filter="all" aria-pressed="true">All Services</button>
          <button type="button" class="filter-pill" data-filter="popular" aria-pressed="false">Most Popular</button>
        </div>`;

  // Asymmetric 2026 Bento Grid:
  // Tile 0 renders as `service-card service-card--featured` (span 2 on desktop);
  // Tiles 1..N (>= 4 tiles) render with exact `class="service-card"` for full compatibility.
  const serviceCardsHtml = copySpec.services
    .map((svc, idx) => {
      const isFeatured = idx === 0;
      const isPopular = idx < 3 || /popular|featured|signature|most|specialist/i.test(String(svc.tag || ''));
      const priceBadgeHtml = svc.priceBadge
        ? `<span class="price-pill">${escapeHtml(svc.priceBadge)}</span>`
        : '';
      const highlightsHtml =
        isFeatured && Array.isArray(svc.featuredHighlights) && svc.featuredHighlights.length > 0
          ? `<ul class="featured-ticks">
              ${svc.featuredHighlights
                .slice(0, 2)
                .map(
                  (item) =>
                    `<li><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg><span>${escapeHtml(item)}</span></li>`,
                )
                .join('\n              ')}
            </ul>`
          : '';

      if (isFeatured) {
        return `
          <article class="service-card service-card--featured" data-popular="true" data-priced="${svc.priceBadge ? 'true' : 'false'}">
            <div class="service-card-top">
              <div class="service-icon service-icon--featured">${renderServiceIconSvg(svc.iconKey)}</div>
              <div class="service-badges">
                ${priceBadgeHtml}
                <span class="service-tag">${escapeHtml(svc.tag || 'Flagship')}</span>
              </div>
            </div>
            <h3>${escapeHtml(svc.title)}</h3>
            <p>${escapeHtml(svc.description)}</p>
            ${highlightsHtml}
            <div class="service-card-foot">
              <button type="button" class="btn-book-service btn-book-service--primary" data-service="${escapeHtml(svc.title)}">
                Book This Service &rarr;
              </button>
            </div>
          </article>`;
      }

      return `
          <article class="service-card" data-popular="${isPopular ? 'true' : 'false'}" data-priced="${svc.priceBadge ? 'true' : 'false'}">
            <div class="service-card-top">
              <div class="service-icon">${renderServiceIconSvg(svc.iconKey)}</div>
              <div class="service-badges">
                ${priceBadgeHtml}
                <span class="service-tag">${escapeHtml(svc.tag || `0${idx + 1}`)}</span>
              </div>
            </div>
            <h3>${escapeHtml(svc.title)}</h3>
            <p>${escapeHtml(svc.description)}</p>
            <div class="service-card-foot">
              <button type="button" class="btn-book-service" data-service="${escapeHtml(svc.title)}">
                Book This Service &rarr;
              </button>
            </div>
          </article>`;
    })
    .join('\n');

  const serviceOptionsHtml = copySpec.services
    .map((svc) => `<option value="${escapeHtml(svc.title)}">${escapeHtml(svc.title)}${svc.priceBadge ? ` (${escapeHtml(svc.priceBadge)})` : ''}</option>`)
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

  const leader = copySpec.leaderProfile || {
    hasNamedLeader: false,
    eyebrow: 'Meet Our Team',
    name: 'Lead Specialist & Team',
    qualification: safeNiche,
    monogram,
    quote: `Committed to attentive, honest local care at ${rawBusinessName}.`,
    promises: ['Clear Upfront Estimates', 'Punctual Appointments', 'Direct WhatsApp Desk'],
  };

  const leaderPromisesHtml = (leader.promises || [])
    .slice(0, 3)
    .map(
      (promise) => `
              <span class="promise-badge">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>
                <span>${escapeHtml(promise)}</span>
              </span>`,
    )
    .join('\n');

  const journeySteps = Array.isArray(copySpec.visitJourney) && copySpec.visitJourney.length >= 3
    ? copySpec.visitJourney.slice(0, 3)
    : [
        { step: '01', title: 'Pick Service & Slot', desc: 'Choose what you need and select a convenient time below.' },
        { step: '02', title: 'Instant WhatsApp Confirmation', desc: 'Get quick confirmation and directions from our desk.' },
        { step: '03', title: 'Calm, Zero-Wait Visit', desc: 'Walk in to clear guidance and attentive care.' },
      ];

  const journeyStepsHtml = journeySteps
    .map(
      (item) => `
          <article class="journey-step reveal">
            <div class="journey-num" aria-hidden="true">${escapeHtml(item.step)}</div>
            <h3>${escapeHtml(item.title)}</h3>
            <p>${escapeHtml(item.desc)}</p>
          </article>`,
    )
    .join('\n');

  const pillarsHtml = copySpec.whyChooseUs
    .slice(0, 4)
    .map(
      (p) => `
            <div class="pillar-card reveal">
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
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
    <span>WhatsApp</span>
  </a>`
    : '';

  const mobileStickyBarHtml = `  <nav class="mobile-sticky-bar" aria-label="Quick Mobile Actions">
    <a class="sticky-action" href="${escapeHtml(directCallHref)}">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
      <span>Call</span>
    </a>
    <a class="sticky-action sticky-action--wa" href="${escapeHtml(directWaHref)}"${verifiedWaDigits ? ' target="_blank" rel="noopener noreferrer"' : ''}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
      <span>WhatsApp</span>
    </a>
    <a class="sticky-action sticky-action--primary" href="#booking">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
      <span>Book Slot</span>
    </a>
  </nav>`;

  const bookingCtaLabel = verifiedWaDigits
    ? 'Send Booking via WhatsApp'
    : 'Confirm Appointment Request';

  const headerPrimaryCtaHref = verifiedWaDigits ? escapeHtml(directWaHref) : '#booking';
  const headerPrimaryCtaTarget = verifiedWaDigits ? ' target="_blank" rel="noopener noreferrer"' : '';

  const designDna = uxSpec.designDna || selectDesignDna({ niche: copySpec.niche });
  const dnaStageHtml = renderCreative3DStageSnippet(designDna);

  return `<!DOCTYPE html>
<html lang="en" data-design-dna="${escapeHtml(designDna.id)}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="description" content="${escapeHtml(copySpec.subheadline)}" />
  <title>${safeBusinessName} | ${safeNiche}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="${escapeHtml(typography.googleFontsHref)}" />
  <script type="application/ld+json">${safeInlineJson(jsonLd)}</script>
  <style>
    :root {
      --bg: ${palette.bg};
      --surface: ${palette.surface};
      --surface-elevated: ${palette.surfaceElevated || palette.surface};
      --surface-tinted: ${palette.surfaceTinted || palette.surfaceAlt};
      --surface-alt: ${palette.surfaceAlt};
      --primary: ${palette.primary};
      --primary-dark: ${palette.primaryDark};
      --soft: ${palette.soft};
      --ink: ${palette.ink};
      --muted: ${palette.muted};
      --accent: ${palette.accent};
      --border: ${palette.border};
      --hairline: ${palette.hairline || palette.border};
      --header-bg: ${palette.headerBg || palette.surface};
      --hero-mesh: ${palette.heroMesh || palette.heroGradient};
      --wa: #16A34A;
      --wa-dark: #15803D;
      --radius: 16px;
      --radius-lg: 22px;
      --shadow: ${palette.cardShadow || '0 10px 28px -18px rgba(15, 23, 42, 0.2)'};
      --shadow-hover: ${palette.cardShadowHover || '0 22px 42px -22px rgba(15, 23, 42, 0.28)'};
      --font-heading: ${typography.headingFont};
      --font-body: ${typography.bodyFont};
    }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    body {
      font-family: var(--font-body);
      background: var(--bg);
      color: var(--ink);
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      overflow-x: hidden;
      overflow-x: clip;
    }
    a { color: inherit; }
    button { font-family: inherit; cursor: pointer; }
    .container { max-width: 1160px; margin: 0 auto; padding: 0 24px; }${previewCss}

    /* Progressive-enhancement scroll reveal */
    .js-reveal .reveal {
      opacity: 0;
      transform: translateY(16px);
      transition: opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1), transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .js-reveal .reveal.is-visible {
      opacity: 1;
      transform: translateY(0);
    }

    /* 1. Frosted-Glass Sticky Header */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 50;
      background: var(--header-bg);
      border-bottom: 1px solid var(--hairline);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
    }
    .header-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 18px;
      min-height: 74px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 11px;
      text-decoration: none;
      font-family: var(--font-heading);
      font-weight: 700;
      font-size: 20px;
      letter-spacing: -0.025em;
      color: var(--ink);
    }
    .brand-mark {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
      color: #FFFFFF;
      display: grid;
      place-items: center;
      font-family: var(--font-body);
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.04em;
      flex-shrink: 0;
      box-shadow: 0 6px 16px -8px rgba(15, 23, 42, 0.45);
    }
    .desktop-nav {
      display: flex;
      align-items: center;
      gap: 26px;
    }
    .desktop-nav a {
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      color: var(--muted);
      transition: color 0.16s ease;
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
      border-radius: 11px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
    }
    .mobile-nav {
      display: none;
      flex-direction: column;
      gap: 6px;
      padding: 12px 24px 20px;
      background: var(--surface);
      border-top: 1px solid var(--hairline);
    }
    .mobile-nav.is-open { display: flex; }
    .mobile-nav a {
      text-decoration: none;
      font-size: 15px;
      font-weight: 600;
      padding: 11px 10px;
      border-radius: 10px;
      color: var(--ink);
    }
    .mobile-nav a:hover { background: var(--surface-tinted); color: var(--primary); }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 12px 24px;
      border-radius: 12px;
      font-weight: 600;
      font-size: 15px;
      text-decoration: none;
      border: 1px solid transparent;
      transition: background 0.18s ease, transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    }
    .btn:active { transform: translateY(1px); }
    .btn-primary {
      background: var(--primary);
      color: #FFFFFF;
      box-shadow: 0 10px 22px -12px rgba(15, 23, 42, 0.45);
    }
    .btn-primary:hover { background: var(--primary-dark); transform: translateY(-1px); }
    .btn-wa {
      background: var(--wa);
      color: #FFFFFF;
      box-shadow: 0 10px 22px -12px rgba(22, 163, 74, 0.65);
    }
    .btn-wa:hover { background: var(--wa-dark); transform: translateY(-1px); }
    .btn-outline {
      background: var(--surface);
      color: var(--ink);
      border-color: var(--border);
    }
    .btn-outline:hover { border-color: var(--primary); color: var(--primary); }

    /* 2. Editorial Split Hero */
    .hero {
      padding: 76px 0 72px;
      background: ${palette.heroMesh || palette.heroGradient}, ${palette.heroGradient};
      border-bottom: 1px solid var(--hairline);
    }
    .hero-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.28fr) minmax(0, 0.88fr);
      gap: 44px;
      align-items: center;
    }
    .hero-badges {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-bottom: 20px;
    }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink);
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 6px 13px;
      border-radius: 999px;
      box-shadow: var(--shadow);
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: #16A34A;
      box-shadow: 0 0 0 4px rgba(22, 163, 74, 0.18);
      flex-shrink: 0;
    }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--primary);
      background: var(--soft);
      padding: 6px 13px;
      border-radius: 999px;
    }
    h1 {
      font-family: var(--font-heading);
      font-size: clamp(36px, 5.2vw, 58px);
      line-height: 1.07;
      letter-spacing: -0.03em;
      margin-bottom: 20px;
      color: var(--ink);
    }
    .hero-sub {
      font-size: 17.5px;
      color: var(--muted);
      max-width: 610px;
      margin-bottom: 30px;
      line-height: 1.65;
    }
    .cta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 36px;
    }
    .trust-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 18px;
      padding-top: 26px;
      border-top: 1px solid var(--hairline);
    }
    .trust-value {
      font-family: var(--font-heading);
      font-size: 23px;
      font-weight: 700;
      color: var(--primary);
      letter-spacing: -0.02em;
    }
    .trust-label {
      font-size: 13px;
      color: var(--muted);
      margin-top: 3px;
    }
    .hero-card {
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 30px;
      box-shadow: var(--shadow-hover);
      position: relative;
      overflow: hidden;
    }
    .hero-card::before {
      content: '';
      position: absolute;
      inset: 0 0 auto 0;
      height: 4px;
      background: linear-gradient(90deg, var(--primary), var(--accent));
    }
    .hero-card-head {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 18px;
    }
    .hero-card-badge {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--accent);
      margin-bottom: 4px;
    }
    .hero-card h2 {
      font-family: var(--font-heading);
      font-size: 22px;
      line-height: 1.2;
      letter-spacing: -0.02em;
    }
    .hero-meta-list {
      list-style: none;
      display: grid;
      gap: 12px;
      margin: 18px 0 24px;
      font-size: 14px;
      color: var(--muted);
    }
    .hero-meta-list li {
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--surface-tinted);
      border: 1px solid var(--hairline);
    }
    .hero-meta-list strong {
      color: var(--ink);
      display: block;
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin-bottom: 2px;
    }

    /* Sections */
    .section { padding: 84px 0; }
    .section-alt {
      background: var(--surface-alt);
      border-top: 1px solid var(--hairline);
      border-bottom: 1px solid var(--hairline);
    }
    .section-tinted {
      background: var(--surface-tinted);
      border-top: 1px solid var(--hairline);
      border-bottom: 1px solid var(--hairline);
    }
    .section-head { max-width: 680px; margin-bottom: 36px; }
    .section-head-row {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 34px;
    }
    .section-head-row .section-head { margin-bottom: 0; }
    .section-kicker {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.09em;
      color: var(--primary);
      margin-bottom: 8px;
    }
    .section-title {
      font-family: var(--font-heading);
      font-size: clamp(26px, 3.6vw, 38px);
      line-height: 1.15;
      letter-spacing: -0.025em;
      margin-bottom: 10px;
    }
    .section-sub { color: var(--muted); font-size: 16px; }

    /* 3. Asymmetric 2026 Bento Grid + Service Filters */
    .service-filters {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 8px;
      padding: 5px;
      background: var(--surface-tinted);
      border: 1px solid var(--border);
      border-radius: 999px;
    }
    .filter-pill {
      border: none;
      background: transparent;
      color: var(--muted);
      font-size: 13px;
      font-weight: 600;
      padding: 8px 15px;
      border-radius: 999px;
      min-height: 36px;
      transition: background 0.16s ease, color 0.16s ease;
    }
    .filter-pill.is-active {
      background: var(--primary);
      color: #FFFFFF;
    }
    .services-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 20px;
    }
    .service-card {
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 26px;
      display: flex;
      flex-direction: column;
      gap: 13px;
      box-shadow: var(--shadow);
      transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
    }
    .service-card.is-hidden { display: none; }
    .service-card:hover {
      transform: translateY(-3px);
      border-color: var(--primary);
      box-shadow: var(--shadow-hover);
    }
    .service-card--featured {
      grid-column: span 2;
      background: linear-gradient(135deg, var(--surface-tinted) 0%, var(--surface-elevated) 68%);
      border-color: var(--primary);
      padding: 30px;
    }
    .service-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .service-badges {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .service-icon {
      width: 46px;
      height: 46px;
      border-radius: 13px;
      background: var(--soft);
      color: var(--primary);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .service-icon--featured {
      background: var(--primary);
      color: #FFFFFF;
    }
    .service-tag {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--primary);
      background: var(--soft);
      padding: 5px 11px;
      border-radius: 999px;
    }
    .price-pill {
      font-size: 13px;
      font-weight: 700;
      color: var(--ink);
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 4px 11px;
      border-radius: 999px;
      letter-spacing: -0.01em;
    }
    .service-card h3 {
      font-family: var(--font-heading);
      font-size: 20px;
      letter-spacing: -0.02em;
      color: var(--ink);
    }
    .service-card--featured h3 { font-size: 25px; }
    .service-card p { font-size: 14.5px; color: var(--muted); flex: 1; }
    .featured-ticks {
      list-style: none;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin: 4px 0 6px;
    }
    .featured-ticks li {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 13.5px;
      font-weight: 500;
      color: var(--ink);
    }
    .featured-ticks svg { color: var(--primary); flex-shrink: 0; margin-top: 3px; }
    .service-card-foot { margin-top: 4px; }
    .btn-book-service {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: transparent;
      border: 1px solid var(--border);
      color: var(--primary);
      font-weight: 600;
      font-size: 14px;
      padding: 9px 15px;
      min-height: 40px;
      border-radius: 10px;
      transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
    }
    .btn-book-service:hover,
    .btn-book-service--primary {
      background: var(--primary);
      border-color: var(--primary);
      color: #FFFFFF;
    }
    .btn-book-service--primary:hover {
      background: var(--primary-dark);
      border-color: var(--primary-dark);
    }

    /* 4. Meet the Doctor / Founder Credibility Spotlight */
    .leader-card {
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 36px;
      box-shadow: var(--shadow);
      display: grid;
      grid-template-columns: minmax(220px, 0.72fr) minmax(0, 1.4fr);
      gap: 36px;
      align-items: center;
    }
    .leader-portrait {
      background: linear-gradient(145deg, var(--surface-tinted) 0%, var(--soft) 100%);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 32px 24px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 14px;
    }
    .brand-logo {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      object-fit: cover;
      border: 1px solid var(--border);
      background: var(--surface);
      flex-shrink: 0;
    }
    .leader-photo {
      width: 112px;
      height: 112px;
      border-radius: 999px;
      object-fit: cover;
      border: 3px solid var(--surface);
      box-shadow: 0 16px 32px -16px rgba(15, 23, 42, 0.45);
    }
    .client-gallery-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 18px;
      margin-bottom: 24px;
    }
    .client-gallery-card {
      margin: 0;
      border-radius: var(--radius);
      overflow: hidden;
      border: 1px solid var(--border);
      background: var(--surface);
      box-shadow: var(--shadow);
    }
    .client-gallery-photo {
      width: 100%;
      height: 220px;
      object-fit: cover;
      display: block;
    }
    .client-video-frame {
      position: relative;
      width: 100%;
      aspect-ratio: 16 / 9;
      border-radius: var(--radius);
      overflow: hidden;
      border: 1px solid var(--border);
      background: #0F172A;
      box-shadow: var(--shadow);
      margin-bottom: 24px;
    }
    .client-video-frame iframe,
    .client-video-frame video {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
    }
    .brochure-cta-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 20px 24px;
      border-radius: var(--radius);
      border: 1px solid var(--border);
      background: var(--surface-tinted);
    }
    .brochure-cta-bar strong {
      display: block;
      font-family: var(--font-heading);
      font-size: 18px;
      margin-bottom: 4px;
    }
    .brochure-cta-bar span {
      font-size: 14px;
      color: var(--muted);
    }
    @media (max-width: 768px) {
      .client-gallery-grid { grid-template-columns: 1fr; }
    }
    .leader-monogram {
      width: 92px;
      height: 92px;
      border-radius: 999px;
      background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
      color: #FFFFFF;
      font-family: var(--font-heading);
      font-size: 32px;
      font-weight: 700;
      display: grid;
      place-items: center;
      box-shadow: 0 16px 32px -16px rgba(15, 23, 42, 0.45);
    }
    .leader-cred-pill {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      color: var(--primary);
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 6px 12px;
      border-radius: 999px;
    }
    .leader-qual {
      font-size: 15px;
      font-weight: 600;
      color: var(--primary);
      margin-bottom: 14px;
    }
    .leader-quote {
      font-family: var(--font-heading);
      font-size: 20px;
      line-height: 1.45;
      color: var(--ink);
      margin-bottom: 22px;
    }
    .promise-list {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .promise-badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 13px;
      font-weight: 600;
      color: var(--ink);
      background: var(--surface-tinted);
      border: 1px solid var(--border);
      padding: 8px 13px;
      border-radius: 10px;
    }
    .promise-badge svg { color: var(--primary); flex-shrink: 0; }

    /* 5. 3-Step Visit Journey Timeline */
    .journey-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 24px;
      position: relative;
    }
    .journey-grid::before {
      content: '';
      position: absolute;
      top: 34px;
      left: 10%;
      right: 10%;
      height: 2px;
      background: linear-gradient(90deg, var(--border), var(--primary), var(--border));
      opacity: 0.55;
      z-index: 0;
    }
    .journey-step {
      position: relative;
      z-index: 1;
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 26px;
      box-shadow: var(--shadow);
    }
    .journey-num {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: var(--primary);
      color: #FFFFFF;
      font-family: var(--font-heading);
      font-size: 17px;
      font-weight: 700;
      display: grid;
      place-items: center;
      margin-bottom: 16px;
    }
    .journey-step h3 {
      font-family: var(--font-heading);
      font-size: 19px;
      margin-bottom: 8px;
      letter-spacing: -0.015em;
    }
    .journey-step p { font-size: 14.5px; color: var(--muted); }

    /* 6. About / Hygiene & Standards */
    .about-grid {
      display: grid;
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.3fr);
      gap: 38px;
      align-items: start;
    }
    .pillars-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    .pillar-card {
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 22px;
      display: flex;
      align-items: flex-start;
      gap: 13px;
      box-shadow: var(--shadow);
    }
    .pillar-check {
      width: 32px;
      height: 32px;
      border-radius: 9px;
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
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 24px;
    }
    .pricing-item h3 { margin: 10px 0 6px; font-size: 18px; }
    .pricing-item p { font-size: 14px; color: var(--muted); }

    /* 7. Interactive WhatsApp Booking Section */
    .booking-grid {
      display: grid;
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
      gap: 28px;
      align-items: start;
    }
    .info-panel, .form-panel {
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 30px;
      box-shadow: var(--shadow);
    }
    .info-list {
      display: grid;
      gap: 14px;
      margin-top: 20px;
    }
    .info-row {
      padding: 15px 16px;
      border-radius: 13px;
      background: var(--surface-tinted);
      border: 1px solid var(--hairline);
    }
    .info-row-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.07em;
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
      min-height: 45px;
      padding: 10px 13px;
      border-radius: 11px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink);
      font-family: inherit;
      font-size: 14px;
    }
    .field textarea { min-height: 84px; resize: vertical; }
    .field input:focus, .field select:focus, .field textarea:focus {
      outline: 2px solid var(--primary);
      outline-offset: 1px;
      border-color: var(--primary);
    }
    .booking-feedback {
      margin-top: 14px;
      padding: 14px 16px;
      border-radius: 11px;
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

    /* 8. Testimonials */
    .testimonials-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 20px;
    }
    .testimonial-card {
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 26px;
      display: flex;
      flex-direction: column;
      gap: 16px;
      box-shadow: var(--shadow);
    }
    .stars { display: inline-flex; gap: 3px; color: #F59E0B; }
    .testimonial-card blockquote {
      font-size: 15px;
      color: var(--ink);
      flex: 1;
      line-height: 1.65;
    }
    .testimonial-author { display: flex; align-items: center; gap: 12px; }
    .author-avatar {
      width: 40px;
      height: 40px;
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

    /* 9. Accessible FAQ Accordion */
    .faq-list {
      display: grid;
      gap: 12px;
      max-width: 840px;
    }
    .faq-item {
      background: var(--surface-elevated);
      border: 1px solid var(--border);
      border-radius: 14px;
      overflow: hidden;
    }
    .faq-trigger {
      width: 100%;
      background: transparent;
      border: none;
      color: var(--ink);
      text-align: left;
      padding: 19px 22px;
      font-size: 15.5px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-height: 56px;
    }
    .faq-chevron { transition: transform 0.2s ease; flex-shrink: 0; color: var(--primary); }
    .faq-trigger[aria-expanded="true"] .faq-chevron { transform: rotate(180deg); }
    .faq-panel {
      padding: 14px 22px 20px;
      font-size: 14.5px;
      color: var(--muted);
      border-top: 1px solid var(--hairline);
    }

    /* 10. Rich Multi-Column Footer, Floating WhatsApp & Mobile Sticky Bar */
    .site-footer {
      border-top: 1px solid var(--hairline);
      background: var(--surface);
      padding: 56px 0 36px;
      color: var(--muted);
      font-size: 14px;
    }
    .footer-columns {
      display: grid;
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 0.8fr) minmax(0, 1fr);
      gap: 32px;
      padding-bottom: 32px;
      border-bottom: 1px solid var(--hairline);
    }
    .footer-col-title {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--ink);
      margin-bottom: 12px;
    }
    .footer-links {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .footer-links a { text-decoration: none; font-weight: 500; }
    .footer-links a:hover { color: var(--primary); }
    .footer-bottom {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-top: 22px;
      font-size: 13px;
    }
    .floating-wa {
      position: fixed;
      right: 20px;
      bottom: 20px;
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
      box-shadow: 0 12px 28px rgba(22, 163, 74, 0.36);
    }
    .floating-wa:hover { background: var(--wa-dark); }
    .mobile-sticky-bar {
      display: none;
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 55;
      background: var(--header-bg);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border-top: 1px solid var(--border);
      padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px));
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      box-shadow: 0 -8px 26px rgba(15, 23, 42, 0.12);
    }
    .sticky-action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 44px;
      border-radius: 11px;
      text-decoration: none;
      font-size: 13px;
      font-weight: 700;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
    }
    .sticky-action--wa {
      background: var(--wa);
      border-color: var(--wa);
      color: #FFFFFF;
    }
    .sticky-action--primary {
      background: var(--primary);
      border-color: var(--primary);
      color: #FFFFFF;
    }

    @media (max-width: 960px) {
      .hero-grid, .about-grid, .booking-grid, .leader-card { grid-template-columns: 1fr; }
      .services-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .service-card--featured { grid-column: span 2; }
      .journey-grid, .testimonials-grid, .footer-columns { grid-template-columns: 1fr; }
      .journey-grid::before { display: none; }
      .desktop-nav { display: none; }
      .nav-toggle { display: inline-flex; }
    }
    @media (max-width: 768px) {
      .mobile-sticky-bar { display: grid; }
      .floating-wa { display: none; }
      .site-footer { padding-bottom: 96px; }
      .services-grid { grid-template-columns: 1fr; }
      .service-card--featured { grid-column: span 1; }
      .featured-ticks { grid-template-columns: 1fr; }
    }
    @media (max-width: 640px) {
      .container { padding: 0 18px; }
      .hero { padding: 50px 0 48px; }
      .section { padding: 58px 0; }
      .pillars-grid, .form-grid { grid-template-columns: 1fr; }
      .trust-strip { grid-template-columns: 1fr; gap: 12px; }
      .header-cta { display: none; }
      .leader-card { padding: 24px; }
    }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        transition-duration: 0.01ms !important;
      }
      .js-reveal .reveal {
        opacity: 1 !important;
        transform: none !important;
      }
    }
    @media print {
      .js-reveal .reveal {
        opacity: 1 !important;
        transform: none !important;
      }
      .mobile-sticky-bar, .floating-wa { display: none !important; }
    }
  </style>
</head>
<body>
${previewMarkup}
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="#top">
        ${brandMarkHtml}
        <span>${safeBusinessName}</span>
      </a>
      <nav class="desktop-nav" aria-label="Primary Navigation">
        <a href="#services">Services</a>
        <a href="#leader">${leaderNavLabel}</a>
        <a href="#journey">Journey</a>
        <a href="#reviews">Reviews</a>
        <a href="#faq">FAQ</a>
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
      <a href="#leader">${leaderNavLabel}</a>
      <a href="#journey">Journey</a>
      <a href="#reviews">Reviews</a>
      <a href="#faq">FAQ</a>
      <a href="#booking">Book Now</a>
    </nav>
  </header>

  <main id="top">
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <div class="hero-badges">
            <div class="status-pill"><span class="status-dot" aria-hidden="true"></span>Accepting Appointments Today &bull; Instant WhatsApp Confirmation</div>
            <div class="eyebrow">${escapeHtml(copySpec.eyebrow)}</div>
          </div>
          <h1>${escapeHtml(copySpec.headline)}</h1>
          <p class="hero-sub">${escapeHtml(copySpec.subheadline)}</p>
          <div class="cta-row">
            <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'}" href="#booking">${escapeHtml(copySpec.primaryCta)}</a>
            <a class="btn btn-outline" href="#services">${escapeHtml(copySpec.secondaryCta)}</a>
          </div>
          <div class="trust-strip">
${trustStatsHtml}
          </div>
          ${dnaStageHtml}
        </div>
        <aside class="hero-card" aria-label="Quick Visit Details">
          <div class="hero-card-head">
            ${renderHeroCrestSvg(uxSpec.industryKey)}
            <div>
              <div class="hero-card-badge">Direct Appointment Desk</div>
              <h2>Plan Your Visit at ${safeBusinessName}</h2>
            </div>
          </div>
          <ul class="hero-meta-list">
            <li>
              <strong>Working Hours</strong>
              <span>${escapeHtml(timings)}</span>
            </li>
            ${
              address
                ? `<li>
              <strong>Location</strong>
              <span>${escapeHtml(address)}</span>
            </li>`
                : ''
            }
            ${
              verifiedWaDigits
                ? `<li>
              <strong>WhatsApp Desk</strong>
              <span>${escapeHtml(displayPhone)}</span>
            </li>`
                : contactEmail
                  ? `<li>
              <strong>Direct Email Desk</strong>
              <span>${escapeHtml(contactEmail)}</span>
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
        <div class="section-head-row">
          <div class="section-head">
            <div class="section-kicker">Services &amp; Treatments</div>
            <h2 class="section-title">${servicesSectionTitle}</h2>
            <p class="section-sub">Select any option below to pre-fill your appointment request and lock in a convenient time slot in seconds.</p>
          </div>
${serviceFilterBarHtml}
        </div>
        <div class="services-grid" id="services-grid">
${serviceCardsHtml}
        </div>
      </div>
    </section>

    <section class="section section-tinted" id="leader">
      <div class="container">
        <div class="leader-card reveal">
          <div class="leader-portrait">
            ${renderLeaderPortraitVisualHtml(clientMedia.ownerPhotoUrl, leader)}
            <span class="leader-cred-pill">${escapeHtml(leader.eyebrow)}</span>
            <div style="font-size:13px;color:var(--muted);">${locality ? escapeHtml(locality) : safeBusinessName}</div>
          </div>
          <div>
            <div class="section-kicker">${escapeHtml(leader.eyebrow)}</div>
            <h2 class="section-title">${escapeHtml(leader.name)}</h2>
            <div class="leader-qual">${escapeHtml(leader.qualification)}</div>
            <p class="leader-quote">&ldquo;${escapeHtml(leader.quote)}&rdquo;</p>
            <div class="promise-list">
${leaderPromisesHtml}
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="section" id="journey">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">How Your Visit Works</div>
          <h2 class="section-title">Three Simple Steps to a Stress-Free Visit</h2>
          <p class="section-sub">Clear scheduling, instant WhatsApp confirmation, and zero waiting room guesswork.</p>
        </div>
        <div class="journey-grid">
${journeyStepsHtml}
        </div>
      </div>
    </section>

    <section class="section section-alt" id="about">
      <div class="container">
        <div class="about-grid">
          <div class="reveal">
            <div class="section-kicker">Standards &amp; Trust</div>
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
${renderSinglePageMediaShowcaseHtml(clientMedia, safeBusinessName, locality)}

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
                <div class="info-row-label">Location</div>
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
        <div class="testimonials-grid reveal">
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
    <div class="container">
      <div class="footer-columns">
        <div>
          <a class="brand" href="#top" style="margin-bottom:12px;">
            ${brandMarkHtml}
            <span>${safeBusinessName}</span>
          </a>
          <p style="max-width:340px;margin-top:8px;">${safeNiche}${locality ? ` serving ${escapeHtml(locality)}` : ''}. Punctual care, clear estimates, and direct WhatsApp slot confirmation.</p>
        </div>
        <div>
          <div class="footer-col-title">Quick Links</div>
          <div class="footer-links">
            <a href="#services">Services</a>
            <a href="#leader">${leaderNavLabel}</a>
            <a href="#journey">How It Works</a>
            <a href="#reviews">Reviews</a>
            <a href="#faq">FAQ</a>
          </div>
        </div>
        <div>
          <div class="footer-col-title">Hours &amp; Desk</div>
          <p>${escapeHtml(timings)}</p>
          ${address ? `<p style="margin-top:6px;">${escapeHtml(address)}</p>` : ''}
          ${displayPhone ? `<p style="margin-top:6px;font-weight:600;color:var(--ink);">${escapeHtml(displayPhone)}</p>` : ''}
        </div>
      </div>
      <div class="footer-bottom">
        <div>&copy; ${year} ${safeBusinessName}. All rights reserved.</div>
        <div><a href="#booking" style="text-decoration:none;font-weight:600;color:var(--primary);">Book an Appointment &rarr;</a></div>
      </div>
    </div>
  </footer>
${floatingWaHtml}
${mobileStickyBarHtml}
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

      // 2. Bento Service Filter Pills
      var filterButtons = document.querySelectorAll('.filter-pill');
      var serviceCards = document.querySelectorAll('#services-grid .service-card');
      for (var f = 0; f < filterButtons.length; f += 1) {
        filterButtons[f].addEventListener('click', function (ev) {
          var activeBtn = ev.currentTarget;
          var mode = activeBtn.getAttribute('data-filter') || 'all';
          for (var b = 0; b < filterButtons.length; b += 1) {
            var isSelf = filterButtons[b] === activeBtn;
            filterButtons[b].classList.toggle('is-active', isSelf);
            filterButtons[b].setAttribute('aria-pressed', isSelf ? 'true' : 'false');
          }
          for (var c = 0; c < serviceCards.length; c += 1) {
            var card = serviceCards[c];
            var show = true;
            if (mode === 'popular') {
              show = card.getAttribute('data-popular') === 'true';
            } else if (mode === 'priced') {
              show = card.getAttribute('data-priced') === 'true';
            }
            card.classList.toggle('is-hidden', !show);
          }
        });
      }

      // 3. Service Card -> Smooth Scroll & Auto-Select Booking Service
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

      // 4. Accessible FAQ Accordion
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

      // 5. Progressive-Enhancement Scroll Reveal (Respects prefers-reduced-motion)
      var revealEls = document.querySelectorAll('.reveal');
      var prefersReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (revealEls.length > 0 && !prefersReduced && typeof IntersectionObserver === 'function') {
        document.documentElement.classList.add('js-reveal');
        var revealInViewport = function () {
          var vh = window.innerHeight || document.documentElement.clientHeight || 800;
          for (var idx = 0; idx < revealEls.length; idx += 1) {
            var el = revealEls[idx];
            if (el.classList.contains('is-visible')) continue;
            var rect = el.getBoundingClientRect();
            if (rect.top <= vh + 40) {
              el.classList.add('is-visible');
            }
          }
        };
        var observer = new IntersectionObserver(
          function (entries) {
            for (var e = 0; e < entries.length; e += 1) {
              if (entries[e].isIntersecting) {
                entries[e].target.classList.add('is-visible');
                observer.unobserve(entries[e].target);
              }
            }
          },
          { threshold: 0.02, rootMargin: '0px 0px 40px 0px' }
        );
        for (var r = 0; r < revealEls.length; r += 1) {
          observer.observe(revealEls[r]);
        }
        revealInViewport();
        window.addEventListener('scroll', revealInViewport, { passive: true });
      } else {
        for (var rv = 0; rv < revealEls.length; rv += 1) {
          revealEls[rv].classList.add('is-visible');
        }
      }

      // 6. Interactive Booking Form (Verified WhatsApp or Safe Inline Confirmation Fallback)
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
 * STAGE 4 — Zoya (`qa-design-critic`): Executable HTML / JS / Mobile / Boutique 2026 QA Engine.
 * Runs 16 real executable checks (7 technical + 4 Client-Eye + 5 Boutique 2026 UX checks)
 * on generated HTML and returns `{ passed, score, defects, checks, byteSize, serviceCardCount }`.
 *
 * @param {string} html
 * @param {{ mode?: 'preview' | 'final', whatsappNumber?: string | null, ownerName?: string | null }} [context]
 */
export function runExecutableHtmlQa(html, context = {}) {
  const source = String(html ?? '');
  const mode = context.mode === 'final' ? 'final' : 'preview';
  const expectedWaDigits = normalizePhoneDigits(context.whatsappNumber);
  const expectedOwnerName = context.ownerName ? sanitizeStudioField(context.ownerName, 80) : '';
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

  // ============================================================================
  // BOUTIQUE 2026 DESIGN & UX QA CHECKS (Zoya #37 — CorpOS v4.6.0 Part 2)
  // ============================================================================

  // 12. Deliberate Editorial Typography Pairing (Google Fonts link + editorial display heading font)
  const hasEditorialHeadingFont = /--font-heading:\s*[^;]*(?:Fraunces|Playfair Display|Space Grotesk)/i.test(source);
  const hasGoogleFontsLink = /<link\b[^>]*fonts\.googleapis\.com/i.test(source);
  const editorialTypographyOk = hasEditorialHeadingFont && hasGoogleFontsLink;
  checks.editorialTypography = editorialTypographyOk;
  if (!editorialTypographyOk) {
    defects.push('MISSING_EDITORIAL_TYPOGRAPHY');
  }

  // 13. Asymmetric 2026 Bento Grid (featured flagship tile)
  const hasAsymmetricBento = /\bservice-card--featured\b/.test(source);
  checks.asymmetricBento = hasAsymmetricBento;
  if (!hasAsymmetricBento) {
    defects.push('MISSING_ASYMMETRIC_BENTO');
  }

  // 14. Leader Credibility Spotlight (#leader) & 3-Step Visit Journey (#journey)
  const hasLeaderSection = /<section\b[^>]*id=["']leader["'][^>]*>/i.test(source);
  const hasJourneySection = /<section\b[^>]*id=["']journey["'][^>]*>/i.test(source);
  const leaderAndJourneyOk = hasLeaderSection && hasJourneySection;
  checks.leaderAndJourney = leaderAndJourneyOk;
  if (!leaderAndJourneyOk) {
    defects.push('MISSING_LEADER_OR_JOURNEY');
  }

  // 15. Mobile-First Sticky Action Bar & Reduced Motion Respect
  const hasMobileStickyBar = /\bmobile-sticky-bar\b/.test(source);
  const hasReducedMotion = /prefers-reduced-motion/i.test(source);
  const mobileStickyAndMotionOk = hasMobileStickyBar && hasReducedMotion;
  checks.mobileStickyAndMotion = mobileStickyAndMotionOk;
  if (!mobileStickyAndMotionOk) {
    defects.push('MISSING_MOBILE_STICKY_OR_REDUCED_MOTION');
  }

  // 16. Owner / Doctor Spotlight Integrity (when context.ownerName is provided, must appear inside #leader)
  let ownerSpotlightOk = true;
  if (expectedOwnerName) {
    const leaderSectionMatch = source.match(/<section\b[^>]*id=["']leader["'][^>]*>([\s\S]*?)<\/section>/i);
    const leaderText = leaderSectionMatch ? stripTags(leaderSectionMatch[1]).toLowerCase() : '';
    ownerSpotlightOk = leaderText.includes(expectedOwnerName.toLowerCase());
    if (!ownerSpotlightOk) {
      defects.push('MISSING_OWNER_IN_LEADER_SECTION');
    }
  }
  checks.ownerSpotlightIntegrity = ownerSpotlightOk;

  // ============================================================================
  // 17. UNIVERSAL WEBSITE SECURITY SHIELD AUDIT (Zoya #37 — CorpOS v4.11.0)
  // ============================================================================
  const secretScan = scanForSecrets(source);
  const hasRawSecrets = !secretScan.clean;
  if (hasRawSecrets) {
    defects.push('RAW_SECRET_IN_HTML');
  }

  // Block javascript:, vbscript:, or data:text/html URIs in HTML attributes
  const htmlWithoutScripts = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  const hasUnsafeUri =
    /\b(?:href|src|action|formaction|poster|data)\s*=\s*["']\s*(?:javascript:|vbscript:|data\s*:\s*text\/html)/i.test(
      htmlWithoutScripts,
    );
  if (hasUnsafeUri) {
    defects.push('UNSAFE_JS_OR_DATA_URI');
  }

  // Block inline event-handler XSS attributes or raw unescaped script injection breakouts
  const hasInlineEventXss =
    /<[a-z][a-z0-9-]*\b[^>]*\bon(?:error|load|click|mouseover|mouseenter|focus|blur|submit|input|animationstart)\s*=/i.test(
      htmlWithoutScripts,
    );
  const hasRawScriptBreakout =
    /["']\s*>\s*<script\b/i.test(source) ||
    /<script\b[^>]*>\s*(?:alert|prompt|confirm|eval)\s*\(/i.test(source);
  if (hasInlineEventXss || hasRawScriptBreakout) {
    defects.push('UNESCAPED_XSS_PAYLOAD');
  }

  // 18. Blocked Raw Paper-Menu / Visiting-Card Image Guard (Part 9 Smart Vision Photo Brain)
  const blockedRawUrls = Array.isArray(context.blockedRawImageUrls)
    ? context.blockedRawImageUrls
    : Array.isArray(context.clientBrief?.blocked_raw_image_urls)
      ? context.clientBrief.blocked_raw_image_urls
      : [];
  let hasBlockedRawImage = false;
  if (blockedRawUrls.length > 0) {
    const blockedNormalized = new Set(
      blockedRawUrls
        .map((u) => String(u || '').trim().toLowerCase())
        .filter(Boolean),
    );
    const imgSrcRe = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    let imgMatch;
    while ((imgMatch = imgSrcRe.exec(htmlWithoutScripts)) !== null) {
      const rawSrc = (imgMatch[1] ?? imgMatch[2] ?? '')
        .replace(/&amp;/gi, '&')
        .trim()
        .toLowerCase();
      if (rawSrc && blockedNormalized.has(rawSrc)) {
        hasBlockedRawImage = true;
        break;
      }
    }
    if (hasBlockedRawImage) {
      defects.push('BLOCKED_RAW_IMAGE_RENDERED');
    }
  }
  checks.noBlockedRawImages = !hasBlockedRawImage;

  checks.securityAudit =
    !hasRawSecrets &&
    !hasUnsafeUri &&
    !hasInlineEventXss &&
    !hasRawScriptBreakout &&
    !hasBlockedRawImage;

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
 * Alias for Zoya QA HTML auditor (`auditWebsiteHtml` -> `runExecutableHtmlQa`).
 */
export const auditWebsiteHtml = runExecutableHtmlQa;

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
  serviceId = null,
  styleOverride = null,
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

  // Stage 1 — Aditi (2026 Boutique UX & Visual Design Architect)
  const uxSpec = runAditiUxBlueprint({
    deal: cleanDeal,
    clientBrief: cleanBrief,
    revisionNotes,
    dealEvents,
    serviceId,
    styleOverride,
  });
  emitStage('prod-ux', 'UX_SPEC_CREATED', {
    industryKey: uxSpec.industryKey,
    themeMode: uxSpec.themeMode,
    primaryColor: uxSpec.palette.primary,
    headingFont: uxSpec.typography?.headingName || 'Fraunces',
    designDnaId: uxSpec.designDna?.id || 'JANEB_CLEAN_3D',
    overrideReason: uxSpec.overrideReason,
  });

  // Stage 2 — Meera (2026 Boutique Conversion Web Copy Engine)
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
    hasNamedLeader: Boolean(copySpec.leaderProfile?.hasNamedLeader),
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

  // Stage 4 — Zoya (Executable HTML/JS/Mobile + Client-Eye + Boutique 2026 QA Critic)
  const qaContext = {
    mode,
    whatsappNumber: effectiveWaPhone,
    ownerName: cleanBrief?.owner_name || null,
    blockedRawImageUrls: cleanBrief?.blocked_raw_image_urls || [],
  };
  let qa = runExecutableHtmlQa(html, qaContext);
  let repairPasses = 0;

  while (!qa.passed && repairPasses < 2) {
    repairPasses += 1;
    emitStage('qa-design-critic', 'QA_CRITIC_REPAIR', {
      pass: repairPasses,
      defects: qa.defects,
      previousScore: qa.score,
    });

    const needsRebuild =
      qa.defects.includes('FIELD_LABEL_LEAK') ||
      qa.defects.includes('CLI_FLAG_LEAK') ||
      qa.defects.includes('PLACE_IN_SERVICES') ||
      qa.defects.includes('TRUNCATED_WORD_LEAK') ||
      qa.defects.includes('MISSING_EDITORIAL_TYPOGRAPHY') ||
      qa.defects.includes('MISSING_ASYMMETRIC_BENTO') ||
      qa.defects.includes('MISSING_LEADER_OR_JOURNEY') ||
      qa.defects.includes('MISSING_MOBILE_STICKY_OR_REDUCED_MOTION') ||
      qa.defects.includes('MISSING_OWNER_IN_LEADER_SECTION') ||
      qa.defects.includes('PREVIEW_FINAL_WATERMARK_MISMATCH') ||
      qa.defects.includes('JS_SYNTAX_ERROR');

    // Targeted deterministic repair pass: sanitize & rebuild cleanly
    if (qa.defects.includes('RAW_EMAIL_OR_PLACEHOLDER_LEAKAGE')) {
      html = sanitizeClientCopy(html);
    }
    if (qa.defects.includes('BROKEN_WHATSAPP_LINK')) {
      html = html.replace(/https?:\/\/wa\.me\/(?:\?|text=)[^"'\s<>]*/gi, '#booking');
    }
    if (needsRebuild) {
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

    qa = runExecutableHtmlQa(html, qaContext);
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
    designDna: uxSpec.designDna,
    copySpec,
    qa,
    repairPasses,
    stageEvents,
  };
}

function effectiveWaDigitsSafe(phone) {
  return normalizePhoneDigits(phone);
}

/**
 * Generates a clean URL-safe filename slug for a service detail page.
 * @param {string} title
 * @returns {string}
 */
export function slugifyServiceName(title) {
  const slug = String(title || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || 'service';
}

const MULTIPAGE_CORE_NAV = [
  { href: 'index.html', label: 'Home' },
  { href: 'about.html', label: 'About' },
  { href: 'services.html', label: 'Services' },
  { href: 'pricing.html', label: 'Pricing' },
  { href: 'gallery.html', label: 'Gallery' },
  { href: 'reviews.html', label: 'Reviews' },
  { href: 'faq.html', label: 'FAQ' },
  { href: 'contact.html', label: 'Contact' },
];

function buildMultiPageCss({ palette, typography, isPreview }) {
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
      opacity: 0.04;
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

  return `
    :root {
      --bg: ${palette.bg};
      --surface: ${palette.surface};
      --surface-elevated: ${palette.surfaceElevated || palette.surface};
      --surface-tinted: ${palette.surfaceTinted || palette.surfaceAlt};
      --surface-alt: ${palette.surfaceAlt};
      --primary: ${palette.primary};
      --primary-dark: ${palette.primaryDark};
      --soft: ${palette.soft};
      --ink: ${palette.ink};
      --muted: ${palette.muted};
      --accent: ${palette.accent};
      --border: ${palette.border};
      --hairline: ${palette.hairline || palette.border};
      --header-bg: ${palette.headerBg || palette.surface};
      --hero-mesh: ${palette.heroMesh || palette.heroGradient};
      --wa: #16A34A;
      --wa-dark: #15803D;
      --radius: 16px;
      --radius-lg: 22px;
      --shadow: ${palette.cardShadow || '0 10px 28px -18px rgba(15, 23, 42, 0.2)'};
      --shadow-hover: ${palette.cardShadowHover || '0 22px 42px -22px rgba(15, 23, 42, 0.28)'};
      --font-heading: ${typography.headingFont};
      --font-body: ${typography.bodyFont};
    }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    body {
      font-family: var(--font-body);
      background: var(--bg);
      color: var(--ink);
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
      overflow-x: hidden;
      overflow-x: clip;
    }
    a { color: inherit; }
    button { font-family: inherit; cursor: pointer; }
    .container { max-width: 1160px; margin: 0 auto; padding: 0 24px; }${previewCss}
    .js-reveal .reveal {
      opacity: 0;
      transform: translateY(16px);
      transition: opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1), transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .js-reveal .reveal.is-visible { opacity: 1; transform: translateY(0); }

    /* Sticky Frosted Header */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 50;
      background: var(--header-bg);
      border-bottom: 1px solid var(--hairline);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
    }
    .header-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-height: 74px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      font-family: var(--font-heading);
      font-weight: 700;
      font-size: 19px;
      letter-spacing: -0.025em;
      color: var(--ink);
      flex-shrink: 0;
    }
    .brand-mark {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
      color: #FFFFFF;
      display: grid;
      place-items: center;
      font-family: var(--font-body);
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.04em;
      flex-shrink: 0;
      box-shadow: 0 6px 16px -8px rgba(15, 23, 42, 0.45);
    }
    .desktop-nav {
      display: flex;
      align-items: center;
      gap: 18px;
      flex-wrap: wrap;
    }
    .desktop-nav a {
      text-decoration: none;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--muted);
      padding: 6px 10px;
      border-radius: 8px;
      transition: color 0.16s ease, background 0.16s ease;
    }
    .desktop-nav a:hover { color: var(--primary); background: var(--surface-tinted); }
    .desktop-nav a.is-active {
      color: var(--primary);
      background: var(--surface-tinted);
      font-weight: 700;
    }
    .header-actions { display: flex; align-items: center; gap: 10px; }
    .nav-toggle {
      display: none;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border-radius: 11px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
    }
    .mobile-nav {
      display: none;
      flex-direction: column;
      gap: 6px;
      padding: 12px 24px 20px;
      background: var(--surface);
      border-top: 1px solid var(--hairline);
    }
    .mobile-nav.is-open { display: flex; }
    .mobile-nav a {
      text-decoration: none;
      font-size: 15px;
      font-weight: 600;
      padding: 11px 12px;
      border-radius: 10px;
      color: var(--ink);
    }
    .mobile-nav a.is-active,
    .mobile-nav a:hover { background: var(--surface-tinted); color: var(--primary); }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 12px 22px;
      border-radius: 12px;
      font-weight: 600;
      font-size: 14.5px;
      text-decoration: none;
      border: 1px solid transparent;
      transition: background 0.18s ease, transform 0.18s ease, border-color 0.18s ease;
    }
    .btn:active { transform: translateY(1px); }
    .btn-primary { background: var(--primary); color: #FFFFFF; box-shadow: 0 10px 22px -12px rgba(15, 23, 42, 0.45); }
    .btn-primary:hover { background: var(--primary-dark); transform: translateY(-1px); }
    .btn-wa { background: var(--wa); color: #FFFFFF; box-shadow: 0 10px 22px -12px rgba(22, 163, 74, 0.65); }
    .btn-wa:hover { background: var(--wa-dark); transform: translateY(-1px); }
    .btn-outline { background: var(--surface); color: var(--ink); border-color: var(--border); }
    .btn-outline:hover { border-color: var(--primary); color: var(--primary); }

    /* Hero & Subpage Hero */
    .hero {
      padding: 72px 0 68px;
      background: ${palette.heroMesh || palette.heroGradient}, ${palette.heroGradient};
      border-bottom: 1px solid var(--hairline);
    }
    .page-hero {
      padding: 54px 0 48px;
      background: ${palette.heroMesh || palette.heroGradient}, ${palette.heroGradient};
      border-bottom: 1px solid var(--hairline);
    }
    .breadcrumb {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 16px;
    }
    .breadcrumb a { text-decoration: none; color: var(--primary); }
    .breadcrumb a:hover { text-decoration: underline; }
    .hero-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.28fr) minmax(0, 0.88fr);
      gap: 42px;
      align-items: center;
    }
    .hero-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 18px; }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink);
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 6px 13px;
      border-radius: 999px;
      box-shadow: var(--shadow);
    }
    .status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--wa); }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--primary);
      background: var(--surface-tinted);
      border: 1px solid var(--border);
      padding: 6px 13px;
      border-radius: 999px;
    }
    .hero h1, .page-hero h1 {
      font-family: var(--font-heading);
      font-size: clamp(32px, 4.6vw, 52px);
      line-height: 1.12;
      letter-spacing: -0.025em;
      margin-bottom: 16px;
      color: var(--ink);
    }
    .hero-sub { font-size: 17px; color: var(--muted); max-width: 640px; margin-bottom: 24px; }
    .cta-row { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 28px; }
    .trust-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      padding-top: 22px;
      border-top: 1px solid var(--hairline);
    }
    .trust-stat {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: var(--shadow);
    }
    .trust-value { font-family: var(--font-heading); font-size: 21px; font-weight: 700; color: var(--primary); }
    .trust-label { font-size: 12.5px; color: var(--muted); margin-top: 2px; }
    .hero-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 26px;
      box-shadow: var(--shadow);
    }
    .hero-card-head { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; }
    .hero-card-badge { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--primary); }
    .hero-card h2 { font-family: var(--font-heading); font-size: 20px; line-height: 1.25; margin-top: 2px; }
    .hero-meta-list { list-style: none; display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px; }
    .hero-meta-list li { padding: 11px 14px; background: var(--surface-tinted); border: 1px solid var(--border); border-radius: 12px; }
    .hero-meta-list strong { display: block; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-bottom: 3px; }
    .hero-meta-list span { font-size: 14px; font-weight: 600; color: var(--ink); }

    /* Sections */
    .section { padding: 72px 0; }
    .section-tinted { background: var(--surface-tinted); border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); }
    .section-alt { background: var(--surface-alt); border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); }
    .section-head-row { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 18px; margin-bottom: 34px; }
    .section-head { max-width: 680px; margin-bottom: 32px; }
    .section-head-row .section-head { margin-bottom: 0; }
    .section-kicker { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--primary); margin-bottom: 8px; }
    .section-title { font-family: var(--font-heading); font-size: clamp(26px, 3.2vw, 38px); line-height: 1.18; letter-spacing: -0.02em; margin-bottom: 10px; }
    .section-sub { font-size: 16px; color: var(--muted); }

    /* Services Bento */
    .service-filters { display: flex; flex-wrap: wrap; gap: 8px; }
    .filter-pill {
      padding: 8px 15px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      font-size: 13px;
      font-weight: 600;
    }
    .filter-pill.is-active { background: var(--primary); color: #FFFFFF; border-color: var(--primary); }
    .services-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
    .service-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 24px;
      display: flex;
      flex-direction: column;
      box-shadow: var(--shadow);
      transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
    }
    .service-card:hover { transform: translateY(-3px); box-shadow: var(--shadow-hover); border-color: var(--primary); }
    .service-card.is-hidden { display: none; }
    .service-card--featured {
      grid-column: span 2;
      background: linear-gradient(145deg, var(--surface) 0%, var(--surface-tinted) 100%);
      border-color: var(--primary);
    }
    .service-card-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
    .service-icon { width: 44px; height: 44px; border-radius: 12px; background: var(--surface-tinted); color: var(--primary); display: grid; place-items: center; border: 1px solid var(--border); }
    .service-icon--featured { background: var(--primary); color: #FFFFFF; border-color: var(--primary); }
    .service-badges { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
    .service-tag { font-size: 11.5px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: var(--surface-tinted); color: var(--primary); border: 1px solid var(--border); }
    .price-pill { font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: var(--primary); color: #FFFFFF; }
    .service-card h3 { font-family: var(--font-heading); font-size: 20px; margin-bottom: 10px; }
    .service-card p { font-size: 14.5px; color: var(--muted); flex: 1; }
    .featured-ticks { list-style: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 16px; }
    .featured-ticks li { display: flex; align-items: flex-start; gap: 7px; font-size: 13.5px; font-weight: 500; color: var(--ink); }
    .featured-ticks svg { color: var(--primary); flex-shrink: 0; margin-top: 3px; }
    .service-card-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 18px; padding-top: 14px; border-top: 1px solid var(--hairline); }
    .service-detail-link { font-size: 13.5px; font-weight: 700; color: var(--primary); text-decoration: none; }
    .service-detail-link:hover { text-decoration: underline; }
    .btn-book-service {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 9px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface-tinted);
      color: var(--primary);
      font-size: 13px;
      font-weight: 700;
      text-decoration: none;
    }
    .btn-book-service--primary { background: var(--primary); color: #FFFFFF; border-color: var(--primary); }

    /* Leader & Journey & Pillars */
    .leader-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 36px;
      display: grid;
      grid-template-columns: minmax(0, 260px) minmax(0, 1fr);
      gap: 32px;
      align-items: center;
      box-shadow: var(--shadow);
    }
    .leader-portrait {
      text-align: center;
      background: var(--surface-tinted);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 26px 18px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }
    .leader-monogram {
      width: 82px;
      height: 82px;
      border-radius: 50%;
      background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
      color: #FFFFFF;
      display: grid;
      place-items: center;
      font-family: var(--font-heading);
      font-size: 28px;
      font-weight: 700;
    }
    .leader-cred-pill { font-size: 12px; font-weight: 700; padding: 5px 12px; border-radius: 999px; background: var(--surface); color: var(--primary); border: 1px solid var(--border); }
    .leader-qual { font-size: 15px; font-weight: 600; color: var(--primary); margin-bottom: 12px; }
    .leader-quote { font-size: 16.5px; color: var(--ink); line-height: 1.7; margin-bottom: 18px; }
    .promise-list { display: flex; flex-wrap: wrap; gap: 10px; }
    .promise-badge { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; padding: 7px 12px; border-radius: 10px; background: var(--surface-tinted); color: var(--ink); border: 1px solid var(--border); }
    .promise-badge svg { color: var(--primary); }
    .journey-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
    .journey-step { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 24px; box-shadow: var(--shadow); }
    .journey-num { font-family: var(--font-heading); font-size: 32px; font-weight: 700; color: var(--primary); margin-bottom: 10px; }
    .journey-step h3 { font-family: var(--font-heading); font-size: 19px; margin-bottom: 8px; }
    .journey-step p { font-size: 14.5px; color: var(--muted); }
    .about-grid, .booking-grid, .service-detail-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 32px; align-items: start; }
    .pillars-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    .pillar-card { display: flex; gap: 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 18px; box-shadow: var(--shadow); }
    .pillar-check { width: 32px; height: 32px; border-radius: 10px; background: var(--surface-tinted); color: var(--primary); display: grid; place-items: center; flex-shrink: 0; }
    .pillar-card h3 { font-size: 15.5px; margin-bottom: 4px; }
    .pillar-card p { font-size: 13.5px; color: var(--muted); }

    /* Pricing, Gallery, Testimonials, FAQ, Booking */
    .pricing-table-grid, .gallery-grid, .testimonials-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
    .pricing-card, .gallery-card, .testimonial-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 24px;
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .brand-logo {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      object-fit: cover;
      border: 1px solid var(--border);
      background: var(--surface);
      flex-shrink: 0;
    }
    .leader-photo {
      width: 100px;
      height: 100px;
      border-radius: 50%;
      object-fit: cover;
      border: 3px solid var(--surface);
      box-shadow: var(--shadow);
    }
    .gallery-visual {
      height: 160px;
      border-radius: 12px;
      background: var(--surface-tinted);
      border: 1px solid var(--border);
      display: grid;
      place-items: center;
      color: var(--primary);
      overflow: hidden;
    }
    .gallery-photo {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .client-video-frame {
      position: relative;
      width: 100%;
      aspect-ratio: 16 / 9;
      border-radius: var(--radius);
      overflow: hidden;
      border: 1px solid var(--border);
      background: #0F172A;
      box-shadow: var(--shadow);
      margin-top: 28px;
    }
    .client-video-frame iframe,
    .client-video-frame video {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
    }
    .brochure-cta-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 20px 24px;
      border-radius: var(--radius);
      border: 1px solid var(--border);
      background: var(--surface-tinted);
      margin-top: 28px;
    }
    .brochure-cta-bar strong {
      display: block;
      font-family: var(--font-heading);
      font-size: 18px;
      margin-bottom: 4px;
    }
    .brochure-cta-bar span {
      font-size: 14px;
      color: var(--muted);
    }
    .stars { display: inline-flex; gap: 3px; color: var(--accent); }
    .testimonial-card blockquote { font-size: 15px; color: var(--ink); flex: 1; }
    .testimonial-author { display: flex; align-items: center; gap: 10px; padding-top: 10px; border-top: 1px solid var(--hairline); }
    .author-avatar { width: 38px; height: 38px; border-radius: 50%; background: var(--primary); color: #FFFFFF; display: grid; place-items: center; font-weight: 700; font-size: 13px; }
    .author-name { font-weight: 700; font-size: 14px; }
    .author-meta { font-size: 12.5px; color: var(--muted); }
    .faq-list { display: flex; flex-direction: column; gap: 12px; max-width: 820px; }
    .faq-item { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow); }
    .faq-trigger {
      width: 100%;
      padding: 18px 20px;
      background: transparent;
      border: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      text-align: left;
      font-size: 15.5px;
      font-weight: 700;
      color: var(--ink);
    }
    .faq-panel { padding: 0 20px 18px; color: var(--muted); font-size: 14.5px; }
    .info-panel, .form-panel { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 28px; box-shadow: var(--shadow); }
    .info-list { display: flex; flex-direction: column; gap: 14px; margin-top: 18px; }
    .info-row { padding: 14px 16px; background: var(--surface-tinted); border: 1px solid var(--border); border-radius: 12px; }
    .info-row-label { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
    .info-row-val { font-size: 15px; font-weight: 600; color: var(--ink); margin-top: 3px; }
    .form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .field { display: flex; flex-direction: column; gap: 6px; }
    .field-full { grid-column: 1 / -1; }
    .field label { font-size: 13px; font-weight: 600; color: var(--ink); }
    .field input, .field select, .field textarea {
      width: 100%;
      min-height: 44px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink);
      font-family: inherit;
      font-size: 14.5px;
    }
    .field textarea { min-height: 88px; resize: vertical; }
    .booking-feedback { display: none; margin-top: 14px; padding: 12px 14px; border-radius: 10px; font-size: 14px; }
    .booking-feedback.is-visible { display: block; }
    .booking-feedback.is-success { background: #DCFCE7; color: #166534; border: 1px solid #86EFAC; }
    .booking-feedback.is-error { background: #FEE2E2; color: #991B1B; border: 1px solid #FCA5A5; }

    /* Footer & Sticky Action Bar */
    .site-footer { padding: 54px 0 36px; background: var(--surface); border-top: 1px solid var(--hairline); color: var(--muted); }
    .footer-columns { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 0.9fr) minmax(0, 1fr); gap: 28px; padding-bottom: 30px; border-bottom: 1px solid var(--hairline); }
    .footer-col-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--ink); margin-bottom: 12px; }
    .footer-links { display: flex; flex-direction: column; gap: 8px; font-size: 14px; }
    .footer-links a { text-decoration: none; font-weight: 500; }
    .footer-links a:hover { color: var(--primary); }
    .footer-bottom { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-top: 20px; font-size: 13px; }
    .floating-wa {
      position: fixed;
      right: 20px;
      bottom: 20px;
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
      box-shadow: 0 12px 28px rgba(22, 163, 74, 0.36);
    }
    .mobile-sticky-bar {
      display: none;
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 55;
      background: var(--header-bg);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border-top: 1px solid var(--border);
      padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px));
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .sticky-action {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: 44px;
      border-radius: 11px;
      text-decoration: none;
      font-size: 13px;
      font-weight: 700;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
    }
    .sticky-action--wa { background: var(--wa); border-color: var(--wa); color: #FFFFFF; }
    .sticky-action--primary { background: var(--primary); border-color: var(--primary); color: #FFFFFF; }

    @media (max-width: 980px) {
      .hero-grid, .about-grid, .booking-grid, .leader-card, .service-detail-grid { grid-template-columns: 1fr; }
      .services-grid, .pricing-table-grid, .gallery-grid, .testimonials-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .service-card--featured { grid-column: span 2; }
      .journey-grid, .footer-columns { grid-template-columns: 1fr; }
      .desktop-nav { display: none; }
      .nav-toggle { display: inline-flex; }
    }
    @media (max-width: 768px) {
      .mobile-sticky-bar { display: grid; }
      .floating-wa { display: none; }
      .site-footer { padding-bottom: 96px; }
      .services-grid, .pricing-table-grid, .gallery-grid, .testimonials-grid { grid-template-columns: 1fr; }
      .service-card--featured { grid-column: span 1; }
      .featured-ticks, .pillars-grid, .form-grid { grid-template-columns: 1fr; }
      .trust-strip { grid-template-columns: 1fr; }
      .header-cta { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
      *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
      .js-reveal .reveal { opacity: 1 !important; transform: none !important; }
    }
  `;
}

function buildMultiPageScript({ rawBusinessName, verifiedWaDigits, contactEmail }) {
  return `
    (function () {
      var BUSINESS_NAME = ${safeInlineJson(rawBusinessName)};
      var WA_PHONE = ${safeInlineJson(verifiedWaDigits || '')};
      var CONTACT_EMAIL = ${safeInlineJson(contactEmail || '')};
      var WA_BASE_URL = 'https://wa.me/';

      var navToggle = document.getElementById('nav-toggle');
      var mobileNav = document.getElementById('mobile-nav');
      if (navToggle && mobileNav) {
        navToggle.addEventListener('click', function () {
          var expanded = navToggle.getAttribute('aria-expanded') === 'true';
          navToggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
          mobileNav.classList.toggle('is-open', !expanded);
        });
      }

      var filterButtons = document.querySelectorAll('.filter-pill');
      var serviceCards = document.querySelectorAll('#services-grid .service-card');
      for (var f = 0; f < filterButtons.length; f += 1) {
        filterButtons[f].addEventListener('click', function (ev) {
          var activeBtn = ev.currentTarget;
          var mode = activeBtn.getAttribute('data-filter') || 'all';
          for (var b = 0; b < filterButtons.length; b += 1) {
            var isSelf = filterButtons[b] === activeBtn;
            filterButtons[b].classList.toggle('is-active', isSelf);
            filterButtons[b].setAttribute('aria-pressed', isSelf ? 'true' : 'false');
          }
          for (var c = 0; c < serviceCards.length; c += 1) {
            var card = serviceCards[c];
            var show = true;
            if (mode === 'popular') show = card.getAttribute('data-popular') === 'true';
            else if (mode === 'priced') show = card.getAttribute('data-priced') === 'true';
            card.classList.toggle('is-hidden', !show);
          }
        });
      }

      var serviceSelect = document.getElementById('booking-service');
      var bookingSection = document.getElementById('booking');
      var serviceButtons = document.querySelectorAll('button.btn-book-service');
      for (var j = 0; j < serviceButtons.length; j += 1) {
        serviceButtons[j].addEventListener('click', function (ev) {
          var svc = ev.currentTarget.getAttribute('data-service') || '';
          if (serviceSelect && svc) serviceSelect.value = svc;
          if (bookingSection && typeof bookingSection.scrollIntoView === 'function') {
            bookingSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      }

      var faqTriggers = document.querySelectorAll('.faq-trigger');
      for (var k = 0; k < faqTriggers.length; k += 1) {
        faqTriggers[k].addEventListener('click', function (ev) {
          var btn = ev.currentTarget;
          var panelId = btn.getAttribute('aria-controls');
          var panel = panelId ? document.getElementById(panelId) : null;
          var isOpen = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
          if (panel) panel.hidden = isOpen;
        });
      }

      var revealEls = document.querySelectorAll('.reveal');
      var prefersReduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (revealEls.length > 0 && !prefersReduced && typeof IntersectionObserver === 'function') {
        document.documentElement.classList.add('js-reveal');
        var observer = new IntersectionObserver(function (entries) {
          for (var e = 0; e < entries.length; e += 1) {
            if (entries[e].isIntersecting) {
              entries[e].target.classList.add('is-visible');
              observer.unobserve(entries[e].target);
            }
          }
        }, { threshold: 0.02, rootMargin: '0px 0px 40px 0px' });
        for (var r = 0; r < revealEls.length; r += 1) observer.observe(revealEls[r]);
      }

      var bookingForm = document.getElementById('booking-form');
      var feedbackEl = document.getElementById('booking-feedback');
      function showFeedback(kind, htmlMessage) {
        if (!feedbackEl) return;
        feedbackEl.className = 'booking-feedback is-visible ' + (kind === 'error' ? 'is-error' : 'is-success');
        feedbackEl.innerHTML = htmlMessage;
      }
      function escapeInlineText(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      }
      if (bookingForm) {
        bookingForm.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameVal = ((document.getElementById('booking-name') || {}).value || '').trim();
          var phoneVal = ((document.getElementById('booking-phone') || {}).value || '').trim();
          var serviceVal = (document.getElementById('booking-service') || {}).value || '';
          var dateVal = (document.getElementById('booking-date') || {}).value || 'Earliest Available';
          var slotVal = (document.getElementById('booking-slot') || {}).value || 'Flexible';
          var noteVal = ((document.getElementById('booking-note') || {}).value || '').trim();
          if (nameVal.length < 2) {
            showFeedback('error', 'Please enter your full name so we can confirm your booking.');
            return;
          }
          if (phoneVal.replace(/[^\\d]/g, '').length < 10) {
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
          if (noteVal) summaryLines.push('- Note: ' + noteVal);
          var messageText = summaryLines.join('\\n');
          if (WA_PHONE && WA_PHONE.length >= 10) {
            var waUrl = WA_BASE_URL + WA_PHONE + '?text=' + encodeURIComponent(messageText);
            showFeedback('success', '<strong>Booking details ready!</strong> Opening WhatsApp for ' + escapeInlineText(serviceVal) + '. <a href="' + waUrl + '" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;font-weight:700;">Tap here if WhatsApp did not open</a>.');
            return;
          }
          var fallbackCta = CONTACT_EMAIL
            ? ' <a href="mailto:' + encodeURIComponent(CONTACT_EMAIL) + '?subject=' + encodeURIComponent('Appointment Request - ' + serviceVal) + '&body=' + encodeURIComponent(messageText) + '" style="text-decoration:underline;font-weight:700;">Send via Email</a>'
            : '';
          showFeedback('success', '<strong>Booking Confirmation Recorded:</strong> Thank you, ' + escapeInlineText(nameVal) + '. Your request for <strong>' + escapeInlineText(serviceVal) + '</strong> (' + escapeInlineText(dateVal) + ', ' + escapeInlineText(slotVal) + ') is ready.' + fallbackCta);
        });
      }
    })();
  `;
}

function renderMultiPageShell({
  pageTitle,
  metaDescription,
  activeNavHref,
  rawBusinessName,
  safeBusinessName,
  safeNiche,
  monogram,
  logoUrl = null,
  uxSpec,
  timings,
  address,
  locality,
  displayPhone,
  verifiedWaDigits,
  contactEmail,
  directWaHref,
  directCallHref,
  isPreview,
  versionTag,
  servicesWithPages,
  jsonLd,
  mainHtml,
  year,
  bookAnchorHref = 'contact.html#booking',
}) {
  const brandMarkHtml = renderBrandMarkHtml(logoUrl, monogram, safeBusinessName);
  const palette = uxSpec.palette;
  const typography = uxSpec.typography || INDUSTRY_TYPOGRAPHY.default;
  const css = buildMultiPageCss({ palette, typography, isPreview });
  const scriptBody = buildMultiPageScript({ rawBusinessName, verifiedWaDigits, contactEmail });

  const previewMarkup = isPreview
    ? `  <div class="preview-banner" role="banner">Preview ${escapeHtml(versionTag)} for ${safeBusinessName} &mdash; Reply to email for any edits</div>
  <div class="preview-watermark" aria-hidden="true"><span>PREVIEW ${escapeHtml(versionTag)} &bull; ${safeBusinessName}</span></div>`
    : '';

  const desktopNavHtml = MULTIPAGE_CORE_NAV.map(
    (item) =>
      `<a href="${item.href}"${item.href === activeNavHref ? ' class="is-active" aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`,
  ).join('\n        ');

  const mobileNavHtml = MULTIPAGE_CORE_NAV.map(
    (item) =>
      `<a href="${item.href}"${item.href === activeNavHref ? ' class="is-active" aria-current="page"' : ''}>${escapeHtml(item.label)}</a>`,
  ).join('\n      ');

  const headerPrimaryCtaHref = verifiedWaDigits ? escapeHtml(directWaHref) : bookAnchorHref;
  const headerPrimaryCtaTarget = verifiedWaDigits ? ' target="_blank" rel="noopener noreferrer"' : '';

  const footerServiceLinks = servicesWithPages
    .slice(0, 6)
    .map((svc) => `<a href="${escapeHtml(svc.filename)}">${escapeHtml(svc.title)}</a>`)
    .join('\n            ');

  const floatingWaHtml = verifiedWaDigits
    ? `  <a class="floating-wa" href="${escapeHtml(directWaHref)}" target="_blank" rel="noopener noreferrer" aria-label="Chat on WhatsApp with ${safeBusinessName}">
    <span>WhatsApp</span>
  </a>`
    : '';

  const mobileStickyBarHtml = `  <nav class="mobile-sticky-bar" aria-label="Quick Mobile Actions">
    <a class="sticky-action" href="${escapeHtml(directCallHref)}"><span>Call</span></a>
    <a class="sticky-action sticky-action--wa" href="${escapeHtml(directWaHref)}"${verifiedWaDigits ? ' target="_blank" rel="noopener noreferrer"' : ''}><span>WhatsApp</span></a>
    <a class="sticky-action sticky-action--primary" href="${escapeHtml(bookAnchorHref)}"><span>Book Slot</span></a>
  </nav>`;

  const designDnaId = uxSpec?.designDna?.id || 'WAYAN_STRUCTURED_10P';

  return `<!DOCTYPE html>
<html lang="en" data-design-dna="${escapeHtml(designDnaId)}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="description" content="${escapeHtml(metaDescription)}" />
  <title>${escapeHtml(pageTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="${escapeHtml(typography.googleFontsHref)}" />
  <script type="application/ld+json">${safeInlineJson(jsonLd)}</script>
  <style>${css}</style>
</head>
<body>
${previewMarkup}
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="index.html">
        ${brandMarkHtml}
        <span>${safeBusinessName}</span>
      </a>
      <nav class="desktop-nav" aria-label="Primary Navigation">
        ${desktopNavHtml}
      </nav>
      <div class="header-actions">
        <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'} header-cta" href="${headerPrimaryCtaHref}"${headerPrimaryCtaTarget}>${verifiedWaDigits ? 'WhatsApp Booking' : 'Book Now'}</a>
        <button type="button" class="nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="mobile-nav" aria-label="Toggle navigation menu">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
      </div>
    </div>
    <nav class="mobile-nav" id="mobile-nav" aria-label="Mobile Navigation">
      ${mobileNavHtml}
    </nav>
  </header>
  <main id="top">
${mainHtml}
  </main>
  <footer class="site-footer">
    <div class="container">
      <div class="footer-columns">
        <div>
          <a class="brand" href="index.html" style="margin-bottom:10px;">
            ${brandMarkHtml}
            <span>${safeBusinessName}</span>
          </a>
          <p style="max-width:320px;margin-top:8px;">${safeNiche}${locality ? ` serving ${escapeHtml(locality)}` : ''}. Punctual care, transparent estimates, and direct WhatsApp slot confirmation.</p>
        </div>
        <div>
          <div class="footer-col-title">Pages</div>
          <div class="footer-links">
            <a href="index.html">Home</a>
            <a href="about.html">About</a>
            <a href="services.html">Services</a>
            <a href="pricing.html">Pricing</a>
            <a href="gallery.html">Gallery</a>
            <a href="reviews.html">Reviews</a>
            <a href="faq.html">FAQ</a>
            <a href="contact.html">Contact</a>
          </div>
        </div>
        <div>
          <div class="footer-col-title">Featured Services</div>
          <div class="footer-links">
            ${footerServiceLinks}
          </div>
        </div>
        <div>
          <div class="footer-col-title">Hours &amp; Location</div>
          <p>${escapeHtml(timings)}</p>
          ${address ? `<p style="margin-top:6px;">${escapeHtml(address)}</p>` : ''}
          ${displayPhone ? `<p style="margin-top:6px;font-weight:600;color:var(--ink);">${escapeHtml(displayPhone)}</p>` : ''}
        </div>
      </div>
      <div class="footer-bottom">
        <div>&copy; ${year} ${safeBusinessName}. All rights reserved.</div>
        <div><a href="contact.html" style="text-decoration:none;font-weight:600;color:var(--primary);">Book an Appointment &rarr;</a></div>
      </div>
    </div>
  </footer>
${floatingWaHtml}
${mobileStickyBarHtml}
  <script>${scriptBody}</script>
</body>
</html>
`;
}

function renderSharedBookingSection({
  copySpec,
  servicesWithPages,
  selectedServiceTitle = '',
  timings,
  address,
  mapsUrl,
  verifiedWaDigits,
  displayPhone,
  directWaHref,
  contactEmail,
  safeBusinessName,
}) {
  const bookingCtaLabel = verifiedWaDigits ? 'Send Booking via WhatsApp' : 'Confirm Appointment Request';
  const serviceOptionsHtml = servicesWithPages
    .map((svc) => {
      const isSelected = selectedServiceTitle && svc.title === selectedServiceTitle ? ' selected' : '';
      return `<option value="${escapeHtml(svc.title)}"${isSelected}>${escapeHtml(svc.title)}${svc.priceBadge ? ` (${escapeHtml(svc.priceBadge)})` : ''}</option>`;
    })
    .join('\n                  ');

  return `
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
                <div class="info-row-label">Location</div>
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
    </section>`;
}

/**
 * Validates every generated `.html` page in a multi-page bundle + checks that
 * every relative `.html` href resolves to a real generated page (0 broken internal links).
 */
function runMultiPageHtmlQa(pages, qaContext) {
  const manifest = Object.keys(pages);
  const pageSet = new Set(manifest);
  const brokenInternalLinks = [];
  const pageDefects = {};
  const pageScores = {};

  // Full 16-point Boutique 2026 QA on index.html
  const indexQa = runExecutableHtmlQa(pages['index.html'] || '', qaContext);
  pageScores['index.html'] = indexQa.score;
  if (indexQa.defects.length > 0) {
    pageDefects['index.html'] = [...indexQa.defects];
  }

  const hrefRe = /href=["']([^"'#?]+\.html)(?:[#?][^"']*)?["']/gi;
  for (const filename of manifest) {
    const html = String(pages[filename] || '');
    let m;
    hrefRe.lastIndex = 0;
    while ((m = hrefRe.exec(html)) !== null) {
      const target = m[1].replace(/^\.\//, '');
      if (!/^https?:\/\//i.test(target) && !pageSet.has(target)) {
        brokenInternalLinks.push({ from: filename, href: m[1] });
      }
    }

    if (filename === 'index.html') continue;

    // Validate structural + JS + zero-leakage + watermark + typography hygiene on every secondary page
    const subQa = runExecutableHtmlQa(html, { ...qaContext, ownerName: null });
    const criticalSubDefects = subQa.defects.filter(
      (d) =>
        d !== 'INSUFFICIENT_DEPTH_OR_SECTIONS' &&
        d !== 'MISSING_ASYMMETRIC_BENTO' &&
        d !== 'MISSING_LEADER_OR_JOURNEY',
    );
    pageScores[filename] =
      criticalSubDefects.length === 0 ? 100 : Math.max(0, 100 - criticalSubDefects.length * 15);
    if (criticalSubDefects.length > 0) {
      pageDefects[filename] = criticalSubDefects;
    }
  }

  const allDefects = [...indexQa.defects];
  if (brokenInternalLinks.length > 0) {
    allDefects.push('BROKEN_INTERNAL_LINKS');
  }
  for (const [file, defs] of Object.entries(pageDefects)) {
    if (file === 'index.html') continue;
    for (const d of defs) {
      allDefects.push(`${file}:${d}`);
    }
  }

  const uniqueDefects = [...new Set(allDefects)];
  const passed = uniqueDefects.length === 0 && brokenInternalLinks.length === 0;
  const score = passed ? 100 : Math.max(0, 100 - uniqueDefects.length * 15);

  return {
    passed,
    score,
    defects: uniqueDefects,
    brokenInternalLinks,
    pageScores,
    totalPages: manifest.length,
    indexQa,
  };
}

/**
 * Multi-Page 2026 Boutique Agency Website Builder (10–15 Interlinked Static HTML5 Pages).
 *
 * Generates:
 *   - 8 Core Pages: `index.html`, `about.html`, `services.html`, `pricing.html`,
 *     `gallery.html`, `reviews.html`, `faq.html`, `contact.html`
 *   - Dynamic Per-Service Detail Pages (`service-<slug>.html`) for EVERY service in `clientBrief.services`
 *     (padded with industry defaults if fewer than 2 services were provided, yielding 10–15 pages total).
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
export function buildMultiPageWebsiteWithWebStudio({
  deal,
  clientBrief = null,
  revisionNotes = [],
  dealEvents = [],
  mode = 'final',
  whatsappPhone = null,
  styleOverride = null,
  onStageEvent = null,
}) {
  const stageEvents = [];
  const emitStage = (agentId, eventType, payload) => {
    const ev = { agentId, eventType, payload };
    stageEvents.push(ev);
    if (typeof onStageEvent === 'function') onStageEvent(ev);
  };

  const cleanDeal = sanitizeDealForStudio(deal);
  const cleanBrief = sanitizeBriefForStudio(clientBrief);

  // Stage 1 — Aditi UX Spec
  const uxSpec = runAditiUxBlueprint({
    deal: cleanDeal,
    clientBrief: cleanBrief,
    revisionNotes,
    dealEvents,
    serviceId: 'multipage_business',
    styleOverride,
  });
  emitStage('prod-ux', 'UX_SPEC_CREATED', {
    industryKey: uxSpec.industryKey,
    themeMode: uxSpec.themeMode,
    primaryColor: uxSpec.palette.primary,
    headingFont: uxSpec.typography?.headingName || 'Fraunces',
    designDnaId: uxSpec.designDna?.id || 'WAYAN_STRUCTURED_10P',
    multipage: true,
  });

  // Stage 2 — Meera Copy Spec (preserve EVERY clean service in clientBrief.services up to 7+ so 8 + services = 10–15 pages)
  const briefServiceCount = Array.isArray(cleanBrief?.services) ? cleanBrief.services.length : 0;
  const copySpec = runMeeraCopyEngine({
    deal: cleanDeal,
    clientBrief: cleanBrief,
    revisionNotes,
    uxSpec,
    maxServices: Math.max(7, briefServiceCount),
  });
  emitStage('sales-copywriter', 'COPY_CREATED', {
    businessName: copySpec.businessName,
    serviceCount: copySpec.services.length,
    multipage: true,
  });

  // Assign deterministic unique filenames (`service-<slug>.html`) for every service
  const usedSlugs = new Set();
  const servicesWithPages = copySpec.services.map((svc) => {
    const baseSlug = slugifyServiceName(svc.title);
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(slug);
    return {
      ...svc,
      slug,
      filename: `service-${slug}.html`,
    };
  });

  const isPreview = mode === 'preview';
  const revCount = Math.max(0, Math.round(Number(cleanDeal?.revisionCount || 0)));
  const versionTag = `v${revCount + 1}`;
  const rawBusinessName = copySpec.businessName || 'Your Business';
  const safeBusinessName = escapeHtml(rawBusinessName);
  const rawNiche = sanitizeStudioNiche(copySpec.niche || 'Local Business Services');
  const safeNiche = escapeHtml(rawNiche);
  const monogram = escapeHtml(getInitialsMonogram(rawBusinessName));

  const verifiedWaDigits =
    normalizePhoneDigits(cleanBrief?.whatsapp_number) ||
    normalizePhoneDigits(whatsappPhone) ||
    normalizePhoneDigits(cleanBrief?.phone_number) ||
    null;
  const displayPhone = verifiedWaDigits ? formatPhoneDisplay(verifiedWaDigits) : '';
  const contactEmail = sanitizeClientCopy(cleanDeal?.contactEmail || '');
  const timings =
    sanitizeStudioField(cleanBrief?.business_timings || '', 120) || 'Mon–Sat, 10:00 AM – 8:00 PM';
  const address = resolveBriefAddress(cleanBrief) || '';
  const locality = sanitizeStudioField(copySpec.locality || '', 90);
  const clientMedia = resolveClientMediaPack(cleanBrief);
  const mapsUrl = clientMedia.mapUrl;
  const defaultWaText = encodeURIComponent(
    `Hello ${rawBusinessName}, I would like to book an appointment.`,
  );
  const directWaHref = verifiedWaDigits
    ? `https://wa.me/${verifiedWaDigits}?text=${defaultWaText}`
    : 'contact.html#booking';
  const directCallHref = verifiedWaDigits ? `tel:+${verifiedWaDigits}` : 'contact.html#booking';
  const year = new Date().getFullYear();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': uxSpec.industryKey === 'dental_medical' ? 'MedicalBusiness' : 'LocalBusiness',
    name: rawBusinessName,
    description: copySpec.subheadline,
    ...(verifiedWaDigits ? { telephone: `+${verifiedWaDigits}` } : {}),
    ...(contactEmail ? { email: contactEmail } : {}),
    ...(address ? { address: { '@type': 'PostalAddress', streetAddress: address } } : {}),
    ...(timings ? { openingHours: timings } : {}),
  };

  const leader = copySpec.leaderProfile;
  const journeySteps = copySpec.visitJourney.slice(0, 3);

  const renderServiceCards = (items, useInlineBookBtn) =>
    items
      .map((svc, idx) => {
        const isFeatured = idx === 0;
        const isPopular = idx < 3 || /popular|featured|signature|most|specialist/i.test(String(svc.tag || ''));
        const priceBadgeHtml = svc.priceBadge
          ? `<span class="price-pill">${escapeHtml(svc.priceBadge)}</span>`
          : '';
        const highlightsHtml =
          isFeatured && Array.isArray(svc.featuredHighlights) && svc.featuredHighlights.length > 0
            ? `<ul class="featured-ticks">
                ${svc.featuredHighlights
                  .slice(0, 2)
                  .map(
                    (item) =>
                      `<li><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg><span>${escapeHtml(item)}</span></li>`,
                  )
                  .join('\n                ')}
              </ul>`
            : '';

        const actionEl = useInlineBookBtn
          ? `<button type="button" class="btn-book-service${isFeatured ? ' btn-book-service--primary' : ''}" data-service="${escapeHtml(svc.title)}">Book Now &rarr;</button>`
          : `<a class="btn-book-service${isFeatured ? ' btn-book-service--primary' : ''}" href="contact.html#booking">Book Now &rarr;</a>`;

        return `
          <article class="service-card${isFeatured ? ' service-card--featured' : ''}" data-popular="${isPopular ? 'true' : 'false'}" data-priced="${svc.priceBadge ? 'true' : 'false'}">
            <div class="service-card-top">
              <div class="service-icon${isFeatured ? ' service-icon--featured' : ''}">${renderServiceIconSvg(svc.iconKey)}</div>
              <div class="service-badges">
                ${priceBadgeHtml}
                <span class="service-tag">${escapeHtml(svc.tag || `0${idx + 1}`)}</span>
              </div>
            </div>
            <h3><a href="${escapeHtml(svc.filename)}" style="text-decoration:none;">${escapeHtml(svc.title)}</a></h3>
            <p>${escapeHtml(svc.description)}</p>
            ${highlightsHtml}
            <div class="service-card-foot">
              <a class="service-detail-link" href="${escapeHtml(svc.filename)}">View Details &rarr;</a>
              ${actionEl}
            </div>
          </article>`;
      })
      .join('\n');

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

  const leaderPromisesHtml = (leader.promises || [])
    .slice(0, 3)
    .map(
      (promise) => `<span class="promise-badge"><span>${escapeHtml(promise)}</span></span>`,
    )
    .join('\n              ');

  const leaderSectionHtml = `
    <section class="section section-tinted" id="leader">
      <div class="container">
        <div class="leader-card reveal">
          <div class="leader-portrait">
            ${renderLeaderPortraitVisualHtml(clientMedia.ownerPhotoUrl, leader)}
            <span class="leader-cred-pill">${escapeHtml(leader.eyebrow)}</span>
            <div style="font-size:13px;color:var(--muted);">${locality ? escapeHtml(locality) : safeBusinessName}</div>
          </div>
          <div>
            <div class="section-kicker">${escapeHtml(leader.eyebrow)}</div>
            <h2 class="section-title">${escapeHtml(leader.name)}</h2>
            <div class="leader-qual">${escapeHtml(leader.qualification)}</div>
            <p class="leader-quote">&ldquo;${escapeHtml(leader.quote)}&rdquo;</p>
            <div class="promise-list">
              ${leaderPromisesHtml}
            </div>
          </div>
        </div>
      </div>
    </section>`;

  const journeySectionHtml = `
    <section class="section" id="journey">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">How Your Visit Works</div>
          <h2 class="section-title">Three Simple Steps to a Stress-Free Visit</h2>
          <p class="section-sub">Clear scheduling, instant WhatsApp confirmation, and transparent guidance from start to finish.</p>
        </div>
        <div class="journey-grid">
          ${journeySteps
            .map(
              (item) => `
          <article class="journey-step reveal">
            <div class="journey-num" aria-hidden="true">${escapeHtml(item.step)}</div>
            <h3>${escapeHtml(item.title)}</h3>
            <p>${escapeHtml(item.desc)}</p>
          </article>`,
            )
            .join('\n')}
        </div>
      </div>
    </section>`;

  const renderFaqAccordion = (faqItems) =>
    faqItems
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

  const testimonialsCardsHtml = copySpec.testimonials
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

  const sharedBookingHtml = renderSharedBookingSection({
    copySpec,
    servicesWithPages,
    timings,
    address,
    mapsUrl,
    verifiedWaDigits,
    displayPhone,
    directWaHref,
    contactEmail,
    safeBusinessName,
  });

  const shellBase = {
    rawBusinessName,
    safeBusinessName,
    safeNiche,
    monogram,
    logoUrl: clientMedia.logoUrl,
    uxSpec,
    timings,
    address,
    locality,
    displayPhone,
    verifiedWaDigits,
    contactEmail,
    directWaHref,
    directCallHref,
    isPreview,
    versionTag,
    servicesWithPages,
    jsonLd,
    year,
  };

  /** @type {Record<string, string>} */
  const pages = {};

  // 1. index.html — Full Boutique 2026 Home Page
  pages['index.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `${rawBusinessName} | ${rawNiche}`,
    metaDescription: copySpec.subheadline,
    activeNavHref: 'index.html',
    bookAnchorHref: '#booking',
    mainHtml: `
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <div class="hero-badges">
            <div class="status-pill"><span class="status-dot" aria-hidden="true"></span>Accepting Appointments Today &bull; Instant WhatsApp Confirmation</div>
            <div class="eyebrow">${escapeHtml(copySpec.eyebrow)}</div>
          </div>
          <h1>${escapeHtml(copySpec.headline)}</h1>
          <p class="hero-sub">${escapeHtml(copySpec.subheadline)}</p>
          <div class="cta-row">
            <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'}" href="#booking">${escapeHtml(copySpec.primaryCta)}</a>
            <a class="btn btn-outline" href="services.html">${escapeHtml(copySpec.secondaryCta)}</a>
          </div>
          <div class="trust-strip">
${trustStatsHtml}
          </div>
          ${renderCreative3DStageSnippet(uxSpec.designDna)}
        </div>
        <aside class="hero-card" aria-label="Quick Visit Details">
          <div class="hero-card-head">
            ${renderHeroCrestSvg(uxSpec.industryKey)}
            <div>
              <div class="hero-card-badge">Direct Appointment Desk</div>
              <h2>Plan Your Visit at ${safeBusinessName}</h2>
            </div>
          </div>
          <ul class="hero-meta-list">
            <li><strong>Working Hours</strong><span>${escapeHtml(timings)}</span></li>
            ${address ? `<li><strong>Location</strong><span>${escapeHtml(address)}</span></li>` : ''}
            ${verifiedWaDigits ? `<li><strong>WhatsApp Desk</strong><span>${escapeHtml(displayPhone)}</span></li>` : ''}
          </ul>
          <a class="btn btn-primary" href="contact.html" style="width:100%;">Visit Contact &amp; Booking Desk &rarr;</a>
        </aside>
      </div>
    </section>

    <section class="section" id="services">
      <div class="container">
        <div class="section-head-row">
          <div class="section-head">
            <div class="section-kicker">Featured Services</div>
            <h2 class="section-title">Explore Services at ${safeBusinessName}</h2>
            <p class="section-sub">Open any service below for full treatment details, FAQs, and instant WhatsApp scheduling.</p>
          </div>
          <a class="btn btn-outline" href="services.html">View All ${servicesWithPages.length} Services &rarr;</a>
        </div>
        <div class="services-grid" id="services-grid">
${renderServiceCards(servicesWithPages, true)}
        </div>
      </div>
    </section>
${leaderSectionHtml}
${journeySectionHtml}
    <section class="section section-alt" id="reviews">
      <div class="container">
        <div class="section-head-row">
          <div class="section-head">
            <div class="section-kicker">Client Stories</div>
            <h2 class="section-title">What Local Clients Say About ${safeBusinessName}</h2>
          </div>
          <a class="btn btn-outline" href="reviews.html">Read More Stories &rarr;</a>
        </div>
        <div class="testimonials-grid reveal">
${testimonialsCardsHtml}
        </div>
      </div>
    </section>

    <section class="section" id="faq">
      <div class="container">
        <div class="section-head-row">
          <div class="section-head">
            <div class="section-kicker">Common Questions</div>
            <h2 class="section-title">Frequently Asked Questions</h2>
          </div>
          <a class="btn btn-outline" href="faq.html">View All FAQs &rarr;</a>
        </div>
        <div class="faq-list">
${renderFaqAccordion(copySpec.faqs.slice(0, 5))}
        </div>
      </div>
    </section>
${sharedBookingHtml}`,
  });

  // 2. about.html
  pages['about.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `About ${rawBusinessName} | ${rawNiche}`,
    metaDescription: copySpec.aboutStory,
    activeNavHref: 'about.html',
    mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>About</span></nav>
        <div class="eyebrow" style="margin-bottom:14px;">${safeNiche}${locality ? ` &bull; ${escapeHtml(locality)}` : ''}</div>
        <h1>${escapeHtml(copySpec.aboutTitle)}</h1>
        <p class="hero-sub">${escapeHtml(copySpec.aboutStory)}</p>
        <div class="cta-row">
          <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'}" href="contact.html">Schedule a Visit</a>
          <a class="btn btn-outline" href="services.html">Explore Services</a>
        </div>
      </div>
    </section>
${leaderSectionHtml}
    <section class="section section-alt">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Our Standards</div>
          <h2 class="section-title">Four Commitments Behind Every Appointment</h2>
        </div>
        <div class="pillars-grid">
          ${copySpec.whyChooseUs
            .map(
              (p) => `
          <div class="pillar-card">
            <div class="pillar-check" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg></div>
            <div><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.desc)}</p></div>
          </div>`,
            )
            .join('\n')}
        </div>
      </div>
    </section>
${journeySectionHtml}`,
  });

  // 3. services.html
  const hasAnyPriced = servicesWithPages.some((s) => Boolean(s.priceBadge));
  pages['services.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `Services | ${rawBusinessName} (${rawNiche})`,
    metaDescription: `Explore all ${servicesWithPages.length} specialized services offered by ${rawBusinessName}.`,
    activeNavHref: 'services.html',
    mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>Services</span></nav>
        <div class="eyebrow" style="margin-bottom:14px;">${safeNiche}</div>
        <h1>Complete Services Directory at ${safeBusinessName}</h1>
        <p class="hero-sub">Select any service card to view full treatment details, step-by-step expectations, FAQs, and transparent estimates.</p>
      </div>
    </section>
    <section class="section">
      <div class="container">
        <div class="section-head-row">
          <div class="section-head">
            <div class="section-kicker">${servicesWithPages.length} Dedicated Services</div>
            <h2 class="section-title">Tailored Care &amp; Transparent Guidance</h2>
          </div>
          <div class="service-filters" role="group" aria-label="Filter services">
            <button type="button" class="filter-pill is-active" data-filter="all" aria-pressed="true">All Services</button>
            <button type="button" class="filter-pill" data-filter="popular" aria-pressed="false">Most Popular</button>
            ${hasAnyPriced ? '<button type="button" class="filter-pill" data-filter="priced" aria-pressed="false">With Pricing</button>' : ''}
          </div>
        </div>
        <div class="services-grid" id="services-grid">
${renderServiceCards(servicesWithPages, false)}
        </div>
      </div>
    </section>`,
  });

  // 4. pricing.html
  pages['pricing.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `Transparent Pricing | ${rawBusinessName}`,
    metaDescription: `Upfront estimates and transparent service guidance at ${rawBusinessName}.`,
    activeNavHref: 'pricing.html',
    mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>Pricing</span></nav>
        <div class="eyebrow" style="margin-bottom:14px;">Upfront Estimates &bull; Zero Hidden Fees</div>
        <h1>Transparent Pricing at ${safeBusinessName}</h1>
        <p class="hero-sub">Every consultation begins with plain-language options and a clear written estimate before any treatment or service starts.</p>
      </div>
    </section>
    <section class="section">
      <div class="container">
        <div class="pricing-table-grid">
          ${servicesWithPages
            .map(
              (svc) => `
          <article class="pricing-card">
            <div class="service-card-top">
              <span class="service-tag">${escapeHtml(svc.tag || 'Standard Care')}</span>
              <span class="price-pill">${escapeHtml(svc.priceBadge || 'Custom Estimate')}</span>
            </div>
            <h3>${escapeHtml(svc.title)}</h3>
            <p style="font-size:14px;color:var(--muted);flex:1;">${escapeHtml(svc.description)}</p>
            <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;">
              <a class="service-detail-link" href="${escapeHtml(svc.filename)}">Full Details &rarr;</a>
              <a class="btn-book-service" href="contact.html#booking">Request Quote</a>
            </div>
          </article>`,
            )
            .join('\n')}
        </div>
${renderClientBrochureBarHtml(clientMedia, safeBusinessName)}
      </div>
    </section>`,
  });

  // 5. gallery.html
  const galleryItems = [
    { title: 'Welcoming Reception & Waiting Lounge', caption: 'Calm, spotless check-in designed for punctual, zero-stress visits.', icon: 'spark' },
    { title: 'Modern Equipment & Precision Suite', caption: 'Updated diagnostic and service setup maintained to strict hygiene standards.', icon: 'shield' },
    { title: 'Private 1-on-1 Consultation Room', caption: 'Unhurried discussions covering options, timelines, and upfront estimates.', icon: 'star' },
    { title: 'Sterilization & Safety Standards', caption: 'Multi-stage sanitization protocols followed consistently before every slot.', icon: 'check' },
    { title: 'Family-Friendly Comfort Care', caption: 'Gentle approach tailored for first-time visitors, seniors, and families.', icon: 'heart' },
    { title: `Convenient ${locality || 'Local'} Access`, caption: address ? `Located at ${address}.` : 'Easy local access with direct WhatsApp guidance and directions.', icon: 'spark' },
  ];
  const galleryCardsHtml =
    clientMedia.galleryImages.length > 0
      ? clientMedia.galleryImages
          .map((imgUrl, idx) => {
            const fallbackMeta = galleryItems[idx % galleryItems.length];
            return `
          <article class="gallery-card">
            <div class="gallery-visual"><img class="gallery-photo" src="${escapeHtml(imgUrl)}" alt="${safeBusinessName} photo ${idx + 1}" loading="lazy" decoding="async" /></div>
            <h3>${escapeHtml(fallbackMeta.title)}</h3>
            <p style="font-size:14px;color:var(--muted);">${escapeHtml(fallbackMeta.caption)}</p>
          </article>`;
          })
          .join('\n')
      : galleryItems
          .map(
            (item) => `
          <article class="gallery-card">
            <div class="gallery-visual">${renderServiceIconSvg(item.icon)}</div>
            <h3>${escapeHtml(item.title)}</h3>
            <p style="font-size:14px;color:var(--muted);">${escapeHtml(item.caption)}</p>
          </article>`,
          )
          .join('\n');

  pages['gallery.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `Gallery & Space | ${rawBusinessName}`,
    metaDescription: `Inside ${rawBusinessName} — hygiene standards, consultation suites, and modern care environment.`,
    activeNavHref: 'gallery.html',
    mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>Gallery</span></nav>
        <div class="eyebrow" style="margin-bottom:14px;">Inside ${safeBusinessName}</div>
        <h1>Space, Standards &amp; Visit Experience</h1>
        <p class="hero-sub">A look at the standards, hygiene discipline, and welcoming atmosphere waiting for you at ${safeBusinessName}.</p>
      </div>
    </section>
    <section class="section">
      <div class="container">
        <div class="gallery-grid">
          ${galleryCardsHtml}
        </div>
${renderClientVideoBlockHtml(clientMedia, safeBusinessName)}
${renderClientBrochureBarHtml(clientMedia, safeBusinessName)}
      </div>
    </section>`,
  });

  // 6. reviews.html
  pages['reviews.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `Client Reviews | ${rawBusinessName}`,
    metaDescription: `Read local patient and client feedback for ${rawBusinessName}.`,
    activeNavHref: 'reviews.html',
    mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>Reviews</span></nav>
        <div class="eyebrow" style="margin-bottom:14px;">Verified Local Trust</div>
        <h1>Client Stories &amp; Feedback</h1>
        <p class="hero-sub">Hear how families and local clients experience care, punctuality, and communication at ${safeBusinessName}.</p>
      </div>
    </section>
    <section class="section">
      <div class="container">
        <div class="testimonials-grid">
${testimonialsCardsHtml}
        </div>
        <div style="margin-top:36px;text-align:center;">
          <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'}" href="contact.html">Book Your Visit Today &rarr;</a>
        </div>
      </div>
    </section>`,
  });

  // 7. faq.html
  const expandedFaqs = [
    ...copySpec.faqs,
    ...servicesWithPages.slice(0, 3).map((svc) => ({
      q: `How do I prepare for ${svc.title} at ${rawBusinessName}?`,
      a: `Book your slot online or via WhatsApp and our desk will share simple preparation steps, expected duration, and transparent estimates${svc.priceBadge ? ` (starting ${svc.priceBadge})` : ''} before your visit.`,
    })),
  ];
  pages['faq.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `FAQ | ${rawBusinessName}`,
    metaDescription: `Frequently asked questions about appointments, timings, pricing, and services at ${rawBusinessName}.`,
    activeNavHref: 'faq.html',
    mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>FAQ</span></nav>
        <div class="eyebrow" style="margin-bottom:14px;">Helpful Answers</div>
        <h1>Frequently Asked Questions</h1>
        <p class="hero-sub">Everything you need to know about scheduling, timings, estimates, and visiting ${safeBusinessName}.</p>
      </div>
    </section>
    <section class="section">
      <div class="container">
        <div class="faq-list">
${renderFaqAccordion(expandedFaqs)}
        </div>
        <div style="margin-top:32px;">
          <a class="btn btn-primary" href="contact.html">Still have a question? Contact Our Desk &rarr;</a>
        </div>
      </div>
    </section>`,
  });

  // 8. contact.html
  pages['contact.html'] = renderMultiPageShell({
    ...shellBase,
    pageTitle: `Contact & Booking | ${rawBusinessName}`,
    metaDescription: `Book an appointment or reach ${rawBusinessName}${address ? ` at ${address}` : ''}.`,
    activeNavHref: 'contact.html',
    bookAnchorHref: '#booking',
    mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="index.html">Home</a><span>/</span><span>Contact</span></nav>
        <div class="eyebrow" style="margin-bottom:14px;">Direct Appointment Desk</div>
        <h1>Visit or Message ${safeBusinessName}</h1>
        <p class="hero-sub">Pick your preferred service and slot below for prompt confirmation${address ? ` at ${address}` : ''}.</p>
      </div>
    </section>
${sharedBookingHtml}`,
  });

  // 9..15+. Dynamic Per-Service Detail Pages (`service-<slug>.html`)
  for (const svc of servicesWithPages) {
    const svcWaText = encodeURIComponent(
      `Hello ${rawBusinessName}, I would like to book ${svc.title}.`,
    );
    const svcWaHref = verifiedWaDigits
      ? `https://wa.me/${verifiedWaDigits}?text=${svcWaText}`
      : '#booking';
    const relatedServices = servicesWithPages.filter((other) => other.filename !== svc.filename).slice(0, 3);
    const svcFaqs = [
      {
        q: `What happens during a ${svc.title} visit at ${rawBusinessName}?`,
        a: `Every ${svc.title} appointment starts with an unhurried assessment, plain-language explanation of your options, and clear upfront confirmation before beginning.`,
      },
      {
        q: `How transparent is the pricing for ${svc.title}?`,
        a: svc.priceBadge
          ? `${svc.title} starts at ${svc.priceBadge}, and our team shares a clear written estimate tailored to your exact case prior to starting.`
          : `We share a clear written estimate before starting ${svc.title} so there are never any hidden charges.`,
      },
      {
        q: `How quickly can I book ${svc.title}?`,
        a: `Use the booking form below or message us on WhatsApp for priority same-day or next-day slots during ${timings}.`,
      },
    ];

    const serviceBookingHtml = renderSharedBookingSection({
      copySpec: {
        ...copySpec,
        bookingHeading: `Book ${svc.title} at ${rawBusinessName}`,
        bookingSubheading: `Pre-selected for ${svc.title} — choose your date and preferred time slot below.`,
      },
      servicesWithPages,
      selectedServiceTitle: svc.title,
      timings,
      address,
      mapsUrl,
      verifiedWaDigits,
      displayPhone,
      directWaHref: svcWaHref,
      contactEmail,
      safeBusinessName,
    });

    pages[svc.filename] = renderMultiPageShell({
      ...shellBase,
      pageTitle: `${svc.title} | ${rawBusinessName} (${rawNiche})`,
      metaDescription: svc.description,
      activeNavHref: 'services.html',
      bookAnchorHref: '#booking',
      mainHtml: `
    <section class="page-hero">
      <div class="container">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <a href="index.html">Home</a><span>/</span><a href="services.html">Services</a><span>/</span><span>${escapeHtml(svc.title)}</span>
        </nav>
        <div class="hero-badges">
          <div class="eyebrow">${safeNiche}${locality ? ` &bull; ${escapeHtml(locality)}` : ''}</div>
          ${svc.priceBadge ? `<span class="price-pill">Starting ${escapeHtml(svc.priceBadge)}</span>` : ''}
        </div>
        <h1>${escapeHtml(svc.title)}</h1>
        <p class="hero-sub">${escapeHtml(svc.description)}</p>
        <div class="cta-row">
          <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'}" href="${escapeHtml(svcWaHref)}"${verifiedWaDigits ? ' target="_blank" rel="noopener noreferrer"' : ''}>Book ${escapeHtml(svc.title)} via WhatsApp</a>
          <a class="btn btn-outline" href="pricing.html">View Pricing Guide</a>
        </div>
      </div>
    </section>

    <section class="section section-tinted" id="journey">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Step-by-Step Process</div>
          <h2 class="section-title">What to Expect During ${escapeHtml(svc.title)}</h2>
        </div>
        <div class="journey-grid">
          <article class="journey-step">
            <div class="journey-num">01</div>
            <h3>Consultation &amp; Assessment</h3>
            <p>Unhurried evaluation of your goals and clear upfront explanation before starting ${escapeHtml(svc.title)}.</p>
          </article>
          <article class="journey-step">
            <div class="journey-num">02</div>
            <h3>Gentle, Modern Delivery</h3>
            <p>Performed by our experienced ${safeBusinessName} team using clean protocols and attentive care.</p>
          </article>
          <article class="journey-step">
            <div class="journey-num">03</div>
            <h3>Post-Visit Guidance</h3>
            <p>Clear aftercare tips and responsive WhatsApp follow-up whenever you have questions.</p>
          </article>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Service FAQs</div>
          <h2 class="section-title">Common Questions About ${escapeHtml(svc.title)}</h2>
        </div>
        <div class="faq-list">
${renderFaqAccordion(svcFaqs)}
        </div>
      </div>
    </section>

    <section class="section section-alt">
      <div class="container">
        <div class="section-head-row">
          <div class="section-head">
            <div class="section-kicker">Explore More</div>
            <h2 class="section-title">Related Services at ${safeBusinessName}</h2>
          </div>
          <a class="btn btn-outline" href="services.html">All Services &rarr;</a>
        </div>
        <div class="services-grid">
          ${relatedServices
            .map(
              (rel) => `
          <article class="service-card">
            <div class="service-card-top">
              <div class="service-icon">${renderServiceIconSvg(rel.iconKey)}</div>
              ${rel.priceBadge ? `<span class="price-pill">${escapeHtml(rel.priceBadge)}</span>` : `<span class="service-tag">${escapeHtml(rel.tag || 'Service')}</span>`}
            </div>
            <h3><a href="${escapeHtml(rel.filename)}" style="text-decoration:none;">${escapeHtml(rel.title)}</a></h3>
            <p>${escapeHtml(rel.description)}</p>
            <div class="service-card-foot">
              <a class="service-detail-link" href="${escapeHtml(rel.filename)}">View Details &rarr;</a>
            </div>
          </article>`,
            )
            .join('\n')}
        </div>
      </div>
    </section>
${serviceBookingHtml}`,
    });
  }

  const manifest = Object.keys(pages);
  emitStage('eng-frontend', 'FRONTEND_BUILT', {
    mode,
    multipage: true,
    pageCount: manifest.length,
    manifest,
    coAuthor: 'eng-dev',
  });

  // Stage 4 — Zoya Multi-Page Executable QA
  const qa = runMultiPageHtmlQa(pages, {
    mode,
    whatsappNumber: verifiedWaDigits,
    ownerName: cleanBrief?.owner_name || null,
    blockedRawImageUrls: cleanBrief?.blocked_raw_image_urls || [],
  });
  emitStage('qa-design-critic', 'QA_CRITIC_PASSED', {
    mode,
    multipage: true,
    passed: qa.passed,
    score: qa.score,
    defects: qa.defects,
    brokenInternalLinks: qa.brokenInternalLinks.length,
    pageCount: manifest.length,
  });

  return {
    pages,
    pageCount: manifest.length,
    manifest,
    uxSpec,
    designDna: uxSpec.designDna,
    copySpec,
    qa,
    stageEvents,
  };
}

// ============================================================================
// UNIVERSAL PRINTABLE WEBSITE QR STANDEE & GOOGLE REVIEW QR CARD (CorpOS v4.11.0)
// Pure zero-dependency deterministic QR-style ISO/IEC 18004 Byte-Mode SVG Encoder
// ============================================================================

const QR_GF_EXP = new Uint8Array(512);
const QR_GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    QR_GF_EXP[i] = x;
    QR_GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    QR_GF_EXP[i] = QR_GF_EXP[i - 255];
  }
})();

function qrGfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
}

function qrRsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = QR_GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= qrGfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function qrComputeEcc(dataBytes, ecCount) {
  const gen = qrRsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (const byte of dataBytes) {
    const factor = byte ^ rem[0];
    for (let i = 0; i < ecCount - 1; i += 1) {
      rem[i] = rem[i + 1] ^ qrGfMul(gen[i + 1], factor);
    }
    rem[ecCount - 1] = qrGfMul(gen[ecCount], factor);
  }
  return rem;
}

// Version specs for ECC Level L (single-block or simple interleaved byte mode up to 154 bytes)
const QR_VERSIONS_L = [
  { version: 2, size: 25, dataCap: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, dataCap: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, dataCap: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { version: 5, size: 37, dataCap: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { version: 6, size: 41, dataCap: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
  { version: 7, size: 45, dataCap: 156, ecPerBlock: 20, blocks: 2, align: [6, 22, 38] },
];

function buildQrMatrix(text) {
  const payloadBytes = new TextEncoder().encode(String(text || '').slice(0, 150));
  const spec =
    QR_VERSIONS_L.find((v) => payloadBytes.length + 2 <= v.dataCap) ||
    QR_VERSIONS_L[QR_VERSIONS_L.length - 1];
  const bytes = payloadBytes.slice(0, Math.max(1, spec.dataCap - 2));

  // Build bit buffer: Mode 0100 (Byte), 8-bit length, payload, terminator, pad to dataCap
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  for (let i = 0; i < 4 && bits.length < spec.dataCap * 8; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) byte = (byte << 1) | (bits[i + b] || 0);
    dataCodewords.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < spec.dataCap) {
    dataCodewords.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }

  // Split into blocks & interleave
  const blockSize = Math.floor(spec.dataCap / spec.blocks);
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = dataCodewords.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(qrComputeEcc(slice, spec.ecPerBlock));
  }
  const finalCodewords = [];
  for (let i = 0; i < blockSize; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) finalCodewords.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (let b = 0; b < spec.blocks; b += 1) finalCodewords.push(ecBlocks[b][i]);
  }

  const size = spec.size;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setModule = (r, c, dark) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = dark ? 1 : 0;
      reserved[r][c] = 1;
    }
  };

  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dark =
          dr >= 0 &&
          dr <= 6 &&
          dc >= 0 &&
          dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  for (const ar of spec.align) {
    for (const ac of spec.align) {
      if (reserved[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setModule(ar + dr, ac + dc, dark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }
  setModule(size - 8, 8, true);

  // Reserve format info strips
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    reserved[8][i] = 1;
    reserved[i][8] = 1;
  }

  // Place data bits (Mask 0: (r + c) % 2 === 0)
  const finalBits = [];
  for (const cw of finalCodewords) {
    for (let bit = 7; bit >= 0; bit -= 1) finalBits.push((cw >>> bit) & 1);
  }
  let bitIndex = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step;
      for (let offset = 0; offset < 2; offset += 1) {
        const c = col - offset;
        if (!reserved[row][c]) {
          const bit = bitIndex < finalBits.length ? finalBits[bitIndex] : 0;
          bitIndex += 1;
          modules[row][c] = (row + c) % 2 === 0 ? bit ^ 1 : bit;
        }
      }
    }
    upward = !upward;
  }

  // Write format info for ECC L (01) + Mask 0 (000) -> 15-bit BCH value 0x77C4
  const formatBits = 0x77c4;
  for (let i = 0; i < 15; i += 1) {
    const bit = (formatBits >>> i) & 1;
    if (i < 6) modules[i][8] = bit;
    else if (i < 8) modules[i + 1][8] = bit;
    else modules[size - 15 + i][8] = bit;

    if (i < 8) modules[8][size - i - 1] = bit;
    else if (i < 9) modules[8][15 - i] = bit;
    else modules[8][14 - i] = bit;
  }

  return modules;
}

function renderQrSvg(url, options = {}) {
  const modules = buildQrMatrix(url);
  const size = modules.length;
  const quiet = 4;
  const viewSize = size + quiet * 2;
  const fg = escapeHtml(options.fg || '#0F172A');
  const bg = escapeHtml(options.bg || '#FFFFFF');
  const label = escapeHtml(options.ariaLabel || `QR code for ${url}`);

  const paths = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="240" height="240" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${viewSize}" height="${viewSize}" fill="${bg}"/><path d="${paths.join('')}" fill="${fg}"/></svg>`;
}

/**
 * Generates a crisp, printable HTML/SVG Counter QR Standee Poster for EVERY live CorpOS website
 * ("Scan to Visit / Book / Order").
 *
 * @param {{
 *   businessName: string,
 *   liveUrl: string,
 *   tagline?: string,
 *   city?: string,
 *   mode?: 'visit' | 'book' | 'order' | string,
 * }} input
 */
export function buildWebsiteQrStandee({
  businessName,
  liveUrl,
  tagline = '',
  city = '',
  mode = 'visit',
}) {
  const safeUrl = sanitizeMediaUrl(liveUrl);
  if (!safeUrl || !/^https:\/\//i.test(safeUrl)) {
    throw new Error('buildWebsiteQrStandee requires a valid https:// liveUrl.');
  }
  const cleanName = sanitizeStudioField(businessName || 'Your Business', 100) || 'Your Business';
  const cleanTagline =
    sanitizeStudioField(tagline || '', 140) ||
    'Instant mobile access to services, pricing, timings & direct WhatsApp booking.';
  const cleanCity = sanitizeStudioField(city || '', 80);
  const normalizedMode = String(mode || 'visit').trim().toLowerCase();

  const badgeByMode = {
    visit: 'Scan to Visit / Book / Order',
    book: 'Scan to Book Your Slot Instantly',
    order: 'Scan to View Menu & Order Now',
  };
  const primaryCallout = badgeByMode[normalizedMode] || 'Scan to Visit / Book / Order';

  const svgQr = renderQrSvg(safeUrl, {
    fg: '#0F172A',
    bg: '#FFFFFF',
    ariaLabel: `QR code to visit ${cleanName} at ${safeUrl}`,
  });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(cleanName)} — Printable Counter QR Standee</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" />
  <style>
    :root { --primary: #0F766E; --ink: #0F172A; --muted: #475569; --bg: #F8FAFC; --surface: #FFFFFF; --border: #CBD5E1; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
      background: var(--bg);
      color: var(--ink);
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .standee {
      width: 100%;
      max-width: 440px;
      background: var(--surface);
      border: 2px solid var(--primary);
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 24px 48px -20px rgba(15, 23, 42, 0.25);
      text-align: center;
    }
    .standee-head {
      background: linear-gradient(135deg, #0F766E 0%, #0B534D 100%);
      color: #FFFFFF;
      padding: 28px 24px 24px;
    }
    .standee-kicker {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
      margin-bottom: 12px;
    }
    .standee-head h1 {
      font-family: "Fraunces", Georgia, serif;
      font-size: 28px;
      line-height: 1.15;
      margin-bottom: 6px;
    }
    .standee-city { font-size: 13.5px; opacity: 0.9; }
    .standee-body { padding: 28px 24px 26px; }
    .standee-callout {
      font-family: "Fraunces", Georgia, serif;
      font-size: 22px;
      font-weight: 700;
      color: var(--primary);
      margin-bottom: 8px;
    }
    .standee-tagline {
      font-size: 14px;
      color: var(--muted);
      line-height: 1.55;
      margin-bottom: 20px;
    }
    .qr-frame {
      display: inline-flex;
      padding: 16px;
      border-radius: 18px;
      border: 2px dashed var(--border);
      background: #FFFFFF;
      margin-bottom: 16px;
    }
    .qr-frame svg { display: block; width: 220px; height: 220px; }
    .url-pill {
      display: inline-block;
      font-size: 13px;
      font-weight: 700;
      color: var(--ink);
      background: #F1F5F9;
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 8px 16px;
      word-break: break-all;
      margin-bottom: 14px;
    }
    .standee-foot {
      font-size: 12px;
      color: var(--muted);
      padding-top: 12px;
      border-top: 1px solid #E2E8F0;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .standee { box-shadow: none; max-width: 148mm; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <article class="standee" data-standee-mode="${escapeHtml(normalizedMode)}">
    <header class="standee-head">
      <div class="standee-kicker">Official Digital Desk &bull; Scan to Visit / Book / Order</div>
      <h1>${escapeHtml(cleanName)}</h1>
      ${cleanCity ? `<div class="standee-city">${escapeHtml(cleanCity)}</div>` : ''}
    </header>
    <div class="standee-body">
      <div class="standee-callout">${escapeHtml(primaryCallout)}</div>
      <p class="standee-tagline">${escapeHtml(cleanTagline)}</p>
      <div class="qr-frame">${svgQr}</div>
      <div><span class="url-pill">${escapeHtml(safeUrl)}</span></div>
      <div class="standee-foot">Open your phone camera &amp; point at the QR code &bull; No app required</div>
    </div>
  </article>
</body>
</html>`;

  return {
    businessName: cleanName,
    liveUrl: safeUrl,
    mode: normalizedMode,
    svgQr,
    html,
  };
}

/**
 * Generates a crisp, printable 5-Star Google Review Counter QR Card for the ₹600 Google Maps SEO pack.
 *
 * @param {{
 *   businessName: string,
 *   reviewUrl: string,
 *   city?: string,
 * }} input
 */
export function buildGoogleReviewQrCard({ businessName, reviewUrl, city = '' }) {
  const safeUrl = sanitizeMediaUrl(reviewUrl);
  if (!safeUrl || !/^https:\/\//i.test(safeUrl)) {
    throw new Error('buildGoogleReviewQrCard requires a valid https:// reviewUrl.');
  }
  const cleanName = sanitizeStudioField(businessName || 'Your Business', 100) || 'Your Business';
  const cleanCity = sanitizeStudioField(city || '', 80);
  const svgQr = renderQrSvg(safeUrl, {
    fg: '#111827',
    bg: '#FFFFFF',
    ariaLabel: `Google Review QR code for ${cleanName}`,
  });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(cleanName)} — Printable Google Review QR Card</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
      background: #FFFBEB;
      color: #0F172A;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .review-card {
      width: 100%;
      max-width: 420px;
      background: #FFFFFF;
      border: 2px solid #D97706;
      border-radius: 24px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 24px 48px -20px rgba(120, 53, 15, 0.22);
    }
    .stars-row {
      color: #F59E0B;
      font-size: 28px;
      letter-spacing: 6px;
      margin-bottom: 10px;
    }
    .kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #B45309;
      margin-bottom: 8px;
    }
    h1 {
      font-family: "Fraunces", Georgia, serif;
      font-size: 25px;
      line-height: 1.2;
      margin-bottom: 8px;
    }
    .sub {
      font-size: 14px;
      color: #475569;
      line-height: 1.55;
      margin-bottom: 18px;
    }
    .qr-frame {
      display: inline-flex;
      padding: 14px;
      border-radius: 16px;
      border: 2px solid #FDE68A;
      background: #FFFFFF;
      margin-bottom: 14px;
    }
    .qr-frame svg { display: block; width: 210px; height: 210px; }
    .foot {
      font-size: 12.5px;
      color: #64748B;
      padding-top: 12px;
      border-top: 1px solid #F1F5F9;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .review-card { box-shadow: none; max-width: 148mm; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <article class="review-card">
    <div class="kicker">Google Review Card &bull; ${cleanCity ? escapeHtml(cleanCity) : 'Local Trust'}</div>
    <div class="stars-row" aria-label="5 out of 5 stars">&#9733;&#9733;&#9733;&#9733;&#9733;</div>
    <h1>Loved your visit at ${escapeHtml(cleanName)}?</h1>
    <p class="sub">Scan below to leave us a quick 10-second Google Review. Your feedback helps local families find us!</p>
    <div class="qr-frame">${svgQr}</div>
    <div class="foot">Point your phone camera at the QR code &bull; Direct Google Review link</div>
  </article>
</body>
</html>`;

  return {
    businessName: cleanName,
    reviewUrl: safeUrl,
    svgQr,
    html,
  };
}

export {
  QR_MICRO_APP_TYPES,
  createMicroAppSignedToken,
  verifyMicroAppSignedToken,
  buildTablesQrSheet,
};

/**
 * CorpOS v4.11.0 Tamper-Proof QR Micro-Web-App Builder (All 6 Local SMB Archetypes):
 *   - `hotel_qr_menu`
 *   - `clinic_qr_token`
 *   - `salon_gym_qr_booking`
 *   - `coaching_qr_admission`
 *   - `midc_qr_catalog`
 *   - `realestate_qr_showcase`
 *
 * Automatically bundles `index.html`, `qr-standee.html`, `_headers`, and `tables-qr-sheet.html`
 * (when applicable) with Zoya 17-point executable HTML/JS/Security QA verification.
 */
export function buildQrMicroAppWithWebStudio({
  appType,
  deal = {},
  clientBrief = {},
  items = [],
  slotCount,
  signingSecret,
  baseUrl,
  styleOverride = null,
}) {
  return buildQrMicroAppBundle({
    appType,
    deal,
    clientBrief,
    items,
    slotCount,
    signingSecret,
    baseUrl,
    styleOverride,
    renderQrSvg,
    buildWebsiteQrStandee,
    runExecutableHtmlQa,
  });
}


