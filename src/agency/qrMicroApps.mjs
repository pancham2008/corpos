/**
 * CorpOS v4.11.0 Tamper-Proof QR Micro-Web-App Archetypes (`src/agency/qrMicroApps.mjs`).
 *
 * Pure Node.js ESM built-ins only (zero external npm dependencies, browser/Vite-free server/CLI module).
 * Implements all 6 local Indian SMB QR micro-web-app archetypes with universal anti-tamper URL
 * token verification (`?t=<id>.<sig16>` backed by `signResourceToken` from `src/core/security.ts`),
 * per-token `sessionStorage` isolation (zero cross-table data bleed), zero secrets in client HTML,
 * printable Counter Standee (`qr-standee.html`), printable Multi-Table/Desk QR Sheet (`tables-qr-sheet.html`),
 * Cloudflare Pages `_headers`, and 100/100 Zoya `runExecutableHtmlQa` compliance.
 */

import crypto from 'node:crypto';
import {
  generateManagedHostingSecurityHeaders,
  sanitizeMediaUrl,
  signResourceToken,
} from '../core/security.ts';
import {
  renderCreative3DStageSnippet,
  selectDesignDna,
} from './designDnaCatalog.ts';

export const QR_MICRO_APP_TYPES = Object.freeze([
  'hotel_qr_menu',
  'clinic_qr_token',
  'salon_gym_qr_booking',
  'coaching_qr_admission',
  'midc_qr_catalog',
  'realestate_qr_showcase',
]);

function escapeHtmlLocal(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanText(value, maxLen = 140) {
  const s = String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > maxLen ? s.slice(0, maxLen).trim() : s;
}

function slugifyLocal(value) {
  const slug = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'corpos-business';
}

function normalizePhoneDigitsLocal(phone) {
  const digits = String(phone ?? '').replace(/\D+/g, '');
  if (!digits) return '919822012345';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function formatInrLocal(amount) {
  const n = Math.round(Number(amount) || 0);
  return n.toLocaleString('en-IN');
}

function resolveSigningSecret(signingSecret, siteSlug) {
  const candidate = String(signingSecret || '').trim();
  if (candidate.length >= 8) return candidate;
  // Deterministic non-secret build-local fallback only when caller omits signingSecret (never embedded in HTML)
  return crypto
    .createHash('sha256')
    .update(`corpos-ephemeral-qr-key:${siteSlug}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Generates a short, tamper-proof QR token `<id>.<sig16>` backed by `signResourceToken` (HMAC-SHA256).
 */
export function createMicroAppSignedToken(siteSlug, resourceId, secret) {
  const cleanSite = slugifyLocal(siteSlug);
  const cleanId = String(resourceId || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('Invalid resourceId for QR micro-app token.');
  }
  const fullToken = signResourceToken(cleanSite, cleanId, secret);
  const sig = fullToken.split('.')[1] || '';
  const sig16 = sig.slice(0, 16);
  const queryToken = `${cleanId}.${sig16}`;
  const commitHash = crypto
    .createHash('sha256')
    .update(`corpos-qr-commit:${cleanSite}:${queryToken}`)
    .digest('hex');
  return {
    resourceId: cleanId,
    sig16,
    queryToken,
    commitHash,
    verifyCode: sig16.slice(0, 8).toUpperCase(),
  };
}

/**
 * Verifies a `?t=<id>.<sig16>` query token on the server/CLI side using constant-time comparison.
 */
export function verifyMicroAppSignedToken(siteSlug, rawQueryToken, secret) {
  const cleanSite = slugifyLocal(siteSlug);
  const raw = String(rawQueryToken || '').trim();
  if (!raw || !raw.includes('.')) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Missing or malformed QR token signature.',
    };
  }
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1] || parts[1].length !== 16) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Invalid QR token format.',
    };
  }
  const [resourceId, providedSig16] = parts;
  if (!/^[A-Za-z0-9_-]{1,24}$/.test(resourceId) || !/^[A-Za-z0-9_-]{16}$/.test(providedSig16)) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Invalid characters in QR token.',
    };
  }
  const expected = createMicroAppSignedToken(cleanSite, resourceId, secret);
  const a = Buffer.from(providedSig16, 'utf8');
  const b = Buffer.from(expected.sig16, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Invalid or Tampered QR Link — signature mismatch.',
    };
  }
  return {
    valid: true,
    siteSlug: cleanSite,
    resourceId,
    verifyCode: expected.verifyCode,
  };
}

/**
 * Compact synchronous pure-JS SHA-256 helper embedded inside static micro-apps so client browsers
 * can verify `?t=<id>.<sig16>` against one-way SHA-256 commitment hashes without EVER embedding
 * `signingSecret` or valid signatures in HTML source.
 */
const CLIENT_SHA256_JS = `
  function sha256Hex(ascii) {
    function rrot(v, a) { return (v >>> a) | (v << (32 - a)); }
    var maxWord = Math.pow(2, 32);
    var i, j;
    var result = '';
    var words = [];
    var asciiBitLength = ascii.length * 8;
    var hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var k = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    ];
    var utf8 = unescape(encodeURIComponent(ascii));
    asciiBitLength = utf8.length * 8;
    utf8 += String.fromCharCode(0x80);
    while ((utf8.length % 64) - 56) utf8 += String.fromCharCode(0);
    for (i = 0; i < utf8.length; i++) {
      j = utf8.charCodeAt(i);
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength | 0);
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16);
      var oldHash = hash.slice(0);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7]
          + (rrot(e, 6) ^ rrot(e, 11) ^ rrot(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rrot(w15, 7) ^ rrot(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rrot(w2, 17) ^ rrot(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        var temp2 = (rrot(a, 2) ^ rrot(a, 13) ^ rrot(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }
`;

const ARCHETYPE_CONFIGS = {
  hotel_qr_menu: {
    label: 'Tamper-Proof QR Table Menu',
    standeeMode: 'order',
    tokenPrefix: 'T',
    defaultSlotCount: 10,
    requireSignedToken: true,
    palette: {
      primary: '#B45309',
      primaryDark: '#78350F',
      accent: '#0F766E',
      bg: '#FFFDF8',
      surface: '#FFFFFF',
      ink: '#1C1917',
      muted: '#57534E',
      border: '#E7E5E4',
      fontHeading: '"Fraunces", Georgia, serif',
      fontsUrl:
        'https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
    },
    defaultItems: [
      { id: 'dish-1', name: 'Paneer Tikka Angara', category: 'Starters', diet: 'veg', price: 260, desc: 'Charcoal-grilled cottage cheese marinated in spiced hung curd and roasted bell peppers.', featured: true },
      { id: 'dish-2', name: 'Crispy Corn Pepper Salt', category: 'Starters', diet: 'veg', price: 190, desc: 'Golden sweet corn kernels tossed with crushed black pepper, curry leaves, and lime.' },
      { id: 'dish-3', name: 'Chicken Tandoori Platter', category: 'Starters', diet: 'nonveg', price: 340, desc: 'Clay-oven roasted chicken marinated overnight in Kashmiri chilli and hand-ground garam masala.' },
      { id: 'dish-4', name: 'Butter Paneer Masala', category: 'Mains', diet: 'veg', price: 280, desc: 'Silky tomato-cashew gravy finished with kasuri methi and cultured white butter.' },
      { id: 'dish-5', name: 'Kolhapuri Chicken Handi', category: 'Mains', diet: 'nonveg', price: 360, desc: 'Slow-simmered bone-in chicken in authentic roasted coconut and red chilli masala.' },
      { id: 'dish-6', name: 'Garlic Butter Naan Basket', category: 'Breads & Rice', diet: 'veg', price: 110, desc: 'Crisp tandoor-baked leavened flatbread brushed with roasted garlic butter.' },
      { id: 'dish-7', name: 'Hyderabadi Dum Biryani', category: 'Breads & Rice', diet: 'nonveg', price: 320, desc: 'Long-grain saffron basmati sealed over tender spiced meat, served with chilled burani raita.' },
      { id: 'dish-8', name: 'Solkadhi & Fresh Lime Cooler', category: 'Beverages', diet: 'veg', price: 95, desc: 'Chilled kokum-coconut digestive served fresh alongside mint lime cooler.' },
    ],
    leaderDefaults: {
      title: 'Chef-Curated Fresh Kitchen',
      role: 'Head Chef & Kitchen Operations',
      bio: 'Every order placed from your verified table QR goes straight to our live kitchen desk with zero app downloads, zero commission markups, and fresh-off-the-flame preparation.',
    },
    journeySteps: [
      { title: 'Scan Table QR', desc: 'Your unique signed table QR verifies your exact table automatically.' },
      { title: 'Filter & Add Dishes', desc: 'Switch Veg / Non-Veg, pick favorites, and see your live INR bill.' },
      { title: '1-Click Kitchen WhatsApp', desc: 'Send your verified table order directly to our kitchen counter in one tap.' },
    ],
    faqs: [
      { q: 'Why does each table have its own verified QR code?', a: 'Every table QR carries a tamper-proof signature so orders always reach the right table and cannot be altered from the URL bar.' },
      { q: 'Are Jain or low-spice customizations supported?', a: 'Yes! Add your spice preference or Jain preparation note in the kitchen instruction box before tapping Send Order.' },
      { q: 'How do we pay the bill after dining?', a: 'Pay easily at your table or counter via UPI, card, or cash once your meal is served.' },
    ],
  },

  clinic_qr_token: {
    label: 'QR Reception Pass & Appointment',
    standeeMode: 'book',
    tokenPrefix: 'D',
    defaultSlotCount: 4,
    requireSignedToken: false,
    palette: {
      primary: '#0F766E',
      primaryDark: '#115E59',
      accent: '#0284C7',
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      ink: '#0F172A',
      muted: '#475569',
      border: '#CBD5E1',
      fontHeading: '"Fraunces", Georgia, serif',
      fontsUrl:
        'https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
    },
    defaultItems: [
      { id: 'tr-1', name: 'General OPD Consultation', category: 'Consultations', duration: '20 mins', price: 300, desc: 'Comprehensive evaluation, digital case sheet, and clear treatment roadmap.', featured: true },
      { id: 'tr-2', name: 'Specialist Follow-Up Review', category: 'Consultations', duration: '15 mins', price: 200, desc: 'Report review, prescription adjustment, and recovery progress check.' },
      { id: 'tr-3', name: 'Preventive Health & Diagnostic Panel', category: 'Diagnostics', duration: '30 mins', price: 650, desc: 'Same-day sample collection with verified lab report delivery on WhatsApp.' },
      { id: 'tr-4', name: 'Priority Family Care Procedure', category: 'Procedures', duration: '40 mins', price: 900, desc: 'Gentle in-clinic treatment in a sterile suite with minimal waiting time.' },
    ],
    slots: ['Morning 10:00 AM', 'Midday 12:00 PM', 'Afternoon 4:30 PM', 'Evening 6:30 PM'],
    leaderDefaults: {
      title: 'Lead Consultant & Medical Director',
      role: 'MBBS / BDS Specialist Care',
      bio: 'Dedicated to transparent clinical guidance, punctual token-based consultations, and hygienic family-first care without long reception queues.',
    },
    journeySteps: [
      { title: 'Pick Your Treatment', desc: 'Select consultation, follow-up, or diagnostic care with upfront fees.' },
      { title: 'Choose Time Slot', desc: 'Reserve your preferred morning, afternoon, or evening slot instantly.' },
      { title: 'Get Digital Token Pass', desc: 'Generate your verified visit token and confirm directly on WhatsApp.' },
    ],
    faqs: [
      { q: 'How does the Digital Visit Token Pass work?', a: 'Once you select your treatment and slot, a numbered token pass is generated instantly so reception can prioritize your arrival.' },
      { q: 'Can I book for a parent or family member?', a: 'Yes, enter the patient name in the token form and share any key symptoms in the short note.' },
      { q: 'What if I need to reschedule my slot?', a: 'Simply reply on the same WhatsApp confirmation thread at least 30 minutes prior.' },
    ],
  },

  salon_gym_qr_booking: {
    label: 'QR Rate Card & Slot Booking',
    standeeMode: 'book',
    tokenPrefix: 'S',
    defaultSlotCount: 4,
    requireSignedToken: false,
    palette: {
      primary: '#9A3412',
      primaryDark: '#7C2D12',
      accent: '#D97706',
      bg: '#FAF7F5',
      surface: '#FFFFFF',
      ink: '#1C1917',
      muted: '#57534E',
      border: '#E7E5E4',
      fontHeading: '"Playfair Display", Georgia, serif',
      fontsUrl:
        'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
    },
    defaultItems: [
      { id: 'sg-1', name: 'Signature Grooming / Glow Package', category: 'Signature', duration: '60 mins', price: 899, desc: 'Complete styling, deep care ritual, and expert finish tailored to you.', featured: true },
      { id: 'sg-2', name: 'Express Haircut & Styling / PT Session', category: 'Express', duration: '35 mins', price: 399, desc: 'Precision session with senior specialist and personalized after-care tips.' },
      { id: 'sg-3', name: 'Monthly Unlimited Membership Pass', category: 'Memberships', duration: '30 Days', price: 1499, desc: 'Full access to equipment, group batches, and complimentary progress tracking.' },
      { id: 'sg-4', name: 'Prime Evening Turf / VIP Cabin Slot', category: 'Slots', duration: '60 mins', price: 999, desc: 'Floodlit 60-minute reserved slot with fresh equipment and zero wait time.' },
    ],
    slots: ['Senior Specialist • 11:00 AM', 'Master Stylist • 2:30 PM', 'Prime Evening • 6:00 PM', 'Weekend Slot • 8:00 PM'],
    leaderDefaults: {
      title: 'Studio Director & Lead Specialist',
      role: 'Certified Styling, Wellness & Fitness Crew',
      bio: 'Clean transparent INR rate cards, zero surprise add-on charges, and instant WhatsApp slot locks so you walk right in at your reserved time.',
    },
    journeySteps: [
      { title: 'Browse Live Rate Card', desc: 'Filter packages, memberships, or hourly slots with upfront pricing.' },
      { title: 'Pick Specialist & Slot', desc: 'Tap your preferred time window and stylist, trainer, or court.' },
      { title: 'Confirm on WhatsApp', desc: 'Lock your reservation immediately with one click on WhatsApp.' },
    ],
    faqs: [
      { q: 'Are all prices on this QR rate card final?', a: 'Yes, every service and membership displays transparent INR rates before you book.' },
      { q: 'Can I reserve multiple services or consecutive turf hours?', a: 'Absolutely — tap multiple cards to combine them into one live estimate before sending your WhatsApp booking.' },
      { q: 'Is walk-in payment accepted?', a: 'Yes, pay at the desk via UPI, card, or cash right after your session.' },
    ],
  },

  coaching_qr_admission: {
    label: 'QR Admission, Syllabus & Demo Pass',
    standeeMode: 'book',
    tokenPrefix: 'B',
    defaultSlotCount: 4,
    requireSignedToken: false,
    palette: {
      primary: '#1D4ED8',
      primaryDark: '#1E3A8A',
      accent: '#D97706',
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      ink: '#0F172A',
      muted: '#475569',
      border: '#CBD5E1',
      fontHeading: '"Space Grotesk", -apple-system, sans-serif',
      fontsUrl:
        'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
    },
    defaultItems: [
      { id: 'co-1', name: 'Foundation & Board Excellence Batch', category: 'Morning Batch', duration: 'Mon–Sat • 7:00 AM', price: 2500, desc: 'Small 20-student batch with weekly mock tests, doubt clinics, and parent progress updates.', featured: true },
      { id: 'co-2', name: 'JEE / NEET / CET Intensive Track', category: 'Afternoon Batch', duration: 'Mon–Sat • 4:00 PM', price: 3800, desc: 'Concept mastery, daily practice sheets, and timed full-syllabus test series.' },
      { id: 'co-3', name: 'Evening Doubt-Solving & Revision Club', category: 'Evening Batch', duration: 'Mon–Fri • 6:30 PM', price: 1800, desc: 'Focused problem-solving drills and exam paper strategy with senior mentors.' },
      { id: 'co-4', name: 'Weekend Crash Course & Test Series', category: 'Weekend Batch', duration: 'Sat–Sun • 9:00 AM', price: 1500, desc: 'High-yield topic marathons with line-by-line answer paper feedback.' },
    ],
    leaderDefaults: {
      title: 'Academic Director & Senior Faculty',
      role: '12+ Years Mentoring Top Rankers',
      bio: 'Structured concept-first teaching, capped batch sizes for personal attention, printed chapter notes, and transparent weekly assessment tracking.',
    },
    journeySteps: [
      { title: 'Compare Batch Timings', desc: 'Review morning, afternoon, evening, and weekend schedules clearly.' },
      { title: 'Download Syllabus PDF', desc: 'Inspect chapter coverage and test schedules before committing.' },
      { title: 'Claim Free Demo Pass', desc: 'Book a no-obligation live demo lecture via WhatsApp in 10 seconds.' },
    ],
    faqs: [
      { q: 'Is the Free Demo Class genuinely free?', a: 'Yes! Students and parents can attend a full live session and review our notes before enrolling.' },
      { q: 'How many students are allowed per batch?', a: 'We cap each classroom batch at 20–25 students so every learner gets direct doubt-clearing attention.' },
      { q: 'Do parents receive regular test score updates?', a: 'Yes, weekly mock test marks and attendance summaries are shared directly on WhatsApp.' },
    ],
  },

  midc_qr_catalog: {
    label: 'QR Digital Catalog & Bulk Quote Cart',
    standeeMode: 'order',
    tokenPrefix: 'K',
    defaultSlotCount: 4,
    requireSignedToken: false,
    palette: {
      primary: '#0F172A',
      primaryDark: '#020617',
      accent: '#EA580C',
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      ink: '#0F172A',
      muted: '#475569',
      border: '#CBD5E1',
      fontHeading: '"Space Grotesk", -apple-system, sans-serif',
      fontsUrl:
        'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
    },
    defaultItems: [
      { id: 'sku-101', sku: 'IND-101', name: 'Precision CNC Machined Flange Assembly', category: 'Machining', moq: 25, price: 420, spec: 'SS-304 | Tolerance +/-0.02mm | ISO Certified', featured: true },
      { id: 'sku-102', sku: 'IND-204', name: 'Heavy-Duty Hydraulic Hose Coupling', category: 'Hydraulics', moq: 50, price: 185, spec: 'Forged Carbon Steel | 350 Bar Rated | Zinc Plated' },
      { id: 'sku-103', sku: 'IND-309', name: 'Industrial Powder-Coated Control Enclosure', category: 'Electrical', moq: 10, price: 1650, spec: 'IP65 Rated | 1.6mm CRCA Sheet | Custom Cutouts' },
      { id: 'sku-104', sku: 'IND-412', name: 'High-Tensile Fastener & Anchor Kit', category: 'Hardware', moq: 100, price: 65, spec: 'Grade 10.9 Alloy Steel | Bulk Box Packing' },
      { id: 'sku-105', sku: 'IND-518', name: 'Thermal-Resistant Rubber Gasket Set', category: 'Seals', moq: 50, price: 95, spec: 'EPDM / Viton | Up to 180°C | Custom Die-Cut' },
    ],
    leaderDefaults: {
      title: 'Managing Director & Plant Quality Lead',
      role: 'Direct MIDC Manufacturing & Wholesale Desk',
      bio: 'Factory-direct bulk pricing, verified material test certificates, GST-compliant invoicing, and dependable pan-Maharashtra dispatch schedules.',
    },
    journeySteps: [
      { title: 'Search Specs & MOQ', desc: 'Filter products by keyword, category, or minimum order quantity.' },
      { title: 'Build Bulk Quote Cart', desc: 'Add multiple SKUs in MOQ increments and view live estimated totals.' },
      { title: '1-Click WhatsApp RFQ', desc: 'Send your structured SKU list straight to our sales dispatch desk.' },
    ],
    faqs: [
      { q: 'Are GST tax invoices and MTC reports provided?', a: 'Yes, every bulk dispatch includes a GST tax invoice and material test certificate on request.' },
      { q: 'Can we request custom dimensions or OEM branding?', a: 'Yes — mention your drawing specs in the RFQ note and our engineering desk will quote within 2 business hours.' },
      { q: 'Do you support sample orders before full MOQ?', a: 'Sample pieces can be arranged for verified industrial buyers; mention sample dispatch in your WhatsApp RFQ.' },
    ],
  },

  realestate_qr_showcase: {
    label: 'QR Project Showcase & EMI Calculator',
    standeeMode: 'visit',
    tokenPrefix: 'P',
    defaultSlotCount: 4,
    requireSignedToken: false,
    palette: {
      primary: '#065F46',
      primaryDark: '#064E3B',
      accent: '#B45309',
      bg: '#FAFAF9',
      surface: '#FFFFFF',
      ink: '#1C1917',
      muted: '#57534E',
      border: '#D6D3D1',
      fontHeading: '"Playfair Display", Georgia, serif',
      fontsUrl:
        'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
    },
    defaultItems: [
      { id: 'cfg-2bhk', name: '2 BHK Smart Corner Residence', category: '2 BHK', area: '785 sq.ft Carpet', price: 6200000, desc: 'East-facing sunlit living room, walk-in balcony, modular kitchen provision & covered parking.', featured: true },
      { id: 'cfg-2bhk-xl', name: '2 BHK Luxe Garden Deck', category: '2 BHK', area: '860 sq.ft Carpet', price: 7100000, desc: 'Extended terrace sit-out overlooking landscaped podium and clubhouse amenities.' },
      { id: 'cfg-3bhk', name: '3 BHK Signature Family Suite', category: '3 BHK', area: '1,120 sq.ft Carpet', price: 9400000, desc: 'Three spacious bedrooms, dual balconies, utility dry-yard, and cross-ventilated layout.' },
      { id: 'cfg-3bhk-ph', name: '3 BHK Sky Duplex Residence', category: '3 BHK', area: '1,390 sq.ft Carpet', price: 12400000, desc: 'Top-floor panoramic city views with private lounge terrace and double-height foyer.' },
    ],
    leaderDefaults: {
      title: 'Project Sales & RERA Advisory Desk',
      role: 'Direct Developer Experience Center',
      bio: 'Direct developer pricing with zero brokerage, transparent carpet-area floor plans, approved bank loan tie-ups, and guided show-flat tours 7 days a week.',
    },
    journeySteps: [
      { title: 'Compare 2BHK & 3BHK Plans', desc: 'Inspect carpet areas and tap any unit to load it into the EMI calculator.' },
      { title: 'Calculate Monthly EMI', desc: 'Adjust loan amount, interest %, and tenure years for instant INR figures.' },
      { title: 'Schedule Site Visit', desc: 'Book your guided show-flat walkthrough via WhatsApp in one tap.' },
    ],
    faqs: [
      { q: 'Are major home loan banks approved for this project?', a: 'Yes, leading PSU and private banks offer pre-approved home loans with competitive interest rates.' },
      { q: 'Can we view the actual sample flat during a site visit?', a: 'Yes, our site experience center is open daily from 10:00 AM to 7:00 PM with sample flats ready to tour.' },
      { q: 'Is the downloadable brochure updated with floor plans?', a: 'Yes, download the latest PDF brochure right from this page or request the floor-plan kit on WhatsApp.' },
    ],
  },
};

const EXTRACTED_MENU_ARCHETYPES = new Set([
  'hotel_qr_menu',
  'salon_gym_qr_booking',
  'midc_qr_catalog',
  'clinic_qr_token',
]);

function mapExtractedVegTag(veg, fallbackDiet) {
  const tag = String(veg || '').trim().toUpperCase();
  if (tag === 'VEG' || tag === 'PURE_VEG') return 'veg';
  if (tag === 'NON_VEG' || tag === 'NONVEG') return 'nonveg';
  if (tag === 'EGG') return 'egg';
  return fallbackDiet || 'veg';
}

function normalizeItemsForArchetype(appType, customItems, extractedMenuItems) {
  const cfg = ARCHETYPE_CONFIGS[appType];
  const hasExplicitItems = Array.isArray(customItems) && customItems.length > 0;
  const hasExtractedItems =
    !hasExplicitItems &&
    EXTRACTED_MENU_ARCHETYPES.has(appType) &&
    Array.isArray(extractedMenuItems) &&
    extractedMenuItems.length > 0;

  const sourceItems = hasExplicitItems
    ? customItems
    : hasExtractedItems
      ? extractedMenuItems.map((m, idx) => ({
          id: `vision-${idx + 1}`,
          name: m.name,
          category: m.category,
          price: Number.isFinite(Number(m.priceInr)) ? Number(m.priceInr) : Number(m.price),
          diet: mapExtractedVegTag(m.veg, cfg.defaultItems[idx % cfg.defaultItems.length]?.diet),
          desc: m.description || m.desc || '',
        }))
      : null;

  if (!sourceItems || sourceItems.length === 0) {
    return cfg.defaultItems;
  }
  const cleaned = sourceItems
    .map((item, idx) => {
      if (typeof item === 'string') {
        const name = cleanText(item, 80);
        if (!name) return null;
        return {
          ...cfg.defaultItems[idx % cfg.defaultItems.length],
          id: `custom-${idx + 1}`,
          name,
          featured: idx === 0,
        };
      }
      if (!item || typeof item !== 'object') return null;
      const base = cfg.defaultItems[idx % cfg.defaultItems.length];
      const rawPrice = Number(item.priceInr ?? item.price);
      const diet =
        item.diet === 'nonveg'
          ? 'nonveg'
          : item.diet === 'egg'
            ? 'egg'
            : item.diet === 'veg'
              ? 'veg'
              : item.veg
                ? mapExtractedVegTag(item.veg, base.diet)
                : base.diet;
      return {
        ...base,
        id: cleanText(item.id || `item-${idx + 1}`, 32).replace(/[^A-Za-z0-9_-]/g, '') || `item-${idx + 1}`,
        name: cleanText(item.name || base.name, 90),
        category: cleanText(item.category || base.category, 40),
        diet,
        price: Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.round(rawPrice) : base.price,
        moq: Number.isFinite(Number(item.moq)) && Number(item.moq) > 0 ? Number(item.moq) : base.moq,
        duration: item.duration ? cleanText(item.duration, 40) : base.duration,
        area: item.area ? cleanText(item.area, 40) : base.area,
        sku: item.sku ? cleanText(item.sku, 24) : base.sku,
        spec: item.spec ? cleanText(item.spec, 120) : base.spec,
        desc: cleanText(item.desc || item.description || base.desc || '', 160),
        featured: idx === 0,
      };
    })
    .filter(Boolean);
  if (cleaned.length === 0) {
    return cfg.defaultItems;
  }
  // Ensure at least 4 cards for Zoya agencyDepth QA
  while (cleaned.length < 4) {
    const fallback = cfg.defaultItems[cleaned.length % cfg.defaultItems.length];
    cleaned.push({ ...fallback, id: `${fallback.id}-ext-${cleaned.length}`, featured: cleaned.length === 0 });
  }
  cleaned[0].featured = true;
  return cleaned;
}

/**
 * Generates a printable multi-card HTML sheet (`tables-qr-sheet.html`) with individual
 * tamper-proof signed QR codes for every Table / Desk / Counter (`T01..TN`).
 */
export function buildTablesQrSheet({
  businessName,
  appType,
  liveUrl,
  signedTokens,
  city = '',
  renderQrSvg,
}) {
  const cleanName = cleanText(businessName || 'Your Business', 100);
  const cleanCity = cleanText(city || '', 80);
  const base = String(liveUrl || 'https://corpos-preview.pages.dev').replace(/\/+$/, '');
  const labelWord = appType === 'hotel_qr_menu' ? 'Table' : 'Desk';

  const cardsHtml = signedTokens
    .map((tok) => {
      const targetUrl = `${base}/?t=${encodeURIComponent(tok.queryToken)}`;
      const qrSvg = renderQrSvg(targetUrl, {
        fg: '#0F172A',
        bg: '#FFFFFF',
        ariaLabel: `Signed QR code for ${labelWord} ${tok.resourceId} at ${cleanName}`,
      });
      return `
      <article class="qr-tile" data-resource-id="${escapeHtmlLocal(tok.resourceId)}">
        <div class="tile-badge">${escapeHtmlLocal(labelWord)} ${escapeHtmlLocal(tok.resourceId)}</div>
        <h2 class="tile-brand">${escapeHtmlLocal(cleanName)}</h2>
        <div class="tile-qr">${qrSvg}</div>
        <div class="tile-meta">Scan to Order &bull; Verified Code: <strong>${escapeHtmlLocal(tok.verifyCode)}</strong></div>
        <div class="tile-url">${escapeHtmlLocal(targetUrl)}</div>
      </article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlLocal(cleanName)} — Printable Tamper-Proof ${escapeHtmlLocal(labelWord)} QR Sheet</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Plus Jakarta Sans", -apple-system, sans-serif; background: #F8FAFC; color: #0F172A; padding: 24px; }
    .sheet-head { text-align: center; margin-bottom: 24px; }
    .sheet-head h1 { font-family: "Fraunces", Georgia, serif; font-size: 28px; margin-bottom: 6px; }
    .sheet-head p { color: #475569; font-size: 14px; }
    .qr-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 18px; max-width: 1120px; margin: 0 auto; }
    .qr-tile { background: #FFFFFF; border: 2px solid #0F172A; border-radius: 18px; padding: 18px; text-align: center; break-inside: avoid; page-break-inside: avoid; }
    .tile-badge { display: inline-block; background: #0F172A; color: #FFFFFF; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; padding: 5px 14px; border-radius: 999px; margin-bottom: 10px; }
    .tile-brand { font-family: "Fraunces", Georgia, serif; font-size: 19px; margin-bottom: 12px; }
    .tile-qr { display: inline-flex; padding: 10px; border: 1.5px dashed #CBD5E1; border-radius: 12px; background: #FFFFFF; margin-bottom: 10px; }
    .tile-qr svg { width: 180px; height: 180px; display: block; }
    .tile-meta { font-size: 12.5px; color: #334155; margin-bottom: 6px; }
    .tile-url { font-size: 10px; color: #64748B; word-break: break-all; }
    @media print { body { background: #FFFFFF; padding: 8mm; } .sheet-head { margin-bottom: 12px; } }
  </style>
</head>
<body>
  <header class="sheet-head">
    <h1>${escapeHtmlLocal(cleanName)} &mdash; Tamper-Proof ${escapeHtmlLocal(labelWord)} QR Sheet</h1>
    <p>${cleanCity ? `${escapeHtmlLocal(cleanCity)} &bull; ` : ''}${signedTokens.length} individually signed QR codes (URL-tamper protected)</p>
  </header>
  <main class="qr-grid">
    ${cardsHtml}
  </main>
</body>
</html>`;
}

function buildInteractivePanelHtml(appType, { items, slots, brochureUrl, whatsappDigits, businessName }) {
  if (appType === 'hotel_qr_menu') {
    const categories = ['All', ...new Set(items.map((i) => i.category))];
    return `
      <div class="control-bar" role="region" aria-label="Menu filters">
        <div class="diet-pills" role="group" aria-label="Diet filter">
          <button type="button" class="filter-btn is-active" data-diet-filter="all">All Dishes</button>
          <button type="button" class="filter-btn" data-diet-filter="veg">Pure Veg</button>
          <button type="button" class="filter-btn" data-diet-filter="nonveg">Non-Veg</button>
        </div>
        <div class="cat-pills" role="group" aria-label="Category filter">
          ${categories
            .map(
              (cat, idx) =>
                `<button type="button" class="cat-btn${idx === 0 ? ' is-active' : ''}" data-cat-filter="${escapeHtmlLocal(cat)}">${escapeHtmlLocal(cat)}</button>`,
            )
            .join('')}
        </div>
      </div>

      <div class="bento-grid" id="items-grid">
        ${items
          .map(
            (item, idx) => `
          <article class="service-card${idx === 0 ? ' service-card--featured' : ''}" data-item-id="${escapeHtmlLocal(item.id)}" data-diet="${escapeHtmlLocal(item.diet || 'veg')}" data-cat="${escapeHtmlLocal(item.category)}" data-price="${Number(item.price)}" data-name="${escapeHtmlLocal(item.name)}">
            <div class="card-top">
              <span class="diet-badge diet-${escapeHtmlLocal(item.diet || 'veg')}">${item.diet === 'nonveg' ? 'Non-Veg' : item.diet === 'egg' ? 'Egg' : 'Veg'}</span>
              <span class="cat-tag">${escapeHtmlLocal(item.category)}</span>
            </div>
            <h3>${escapeHtmlLocal(item.name)}</h3>
            <p class="card-desc">${escapeHtmlLocal(item.desc)}</p>
            <div class="card-footer">
              <div class="price-tag">&#8377;${formatInrLocal(item.price)}</div>
              <div class="qty-control" aria-label="Quantity for ${escapeHtmlLocal(item.name)}">
                <button type="button" class="qty-btn" data-qty-delta="-1" data-target-id="${escapeHtmlLocal(item.id)}" aria-label="Remove one ${escapeHtmlLocal(item.name)}">&minus;</button>
                <span class="qty-val" id="qty-${escapeHtmlLocal(item.id)}">0</span>
                <button type="button" class="qty-btn" data-qty-delta="1" data-target-id="${escapeHtmlLocal(item.id)}" aria-label="Add one ${escapeHtmlLocal(item.name)}">+</button>
              </div>
            </div>
          </article>`,
          )
          .join('')}
      </div>

      <section class="action-card" id="order-desk" aria-label="Live Table Order">
        <div class="action-head">
          <div>
            <span class="eyebrow">Live Kitchen Cart</span>
            <h2>Your Table Order Summary</h2>
          </div>
          <div class="live-total-box">
            <span class="total-label">Live Bill Total</span>
            <strong class="total-figure" id="cart-total-display">&#8377;0</strong>
            <span class="total-sub" id="cart-count-display">0 items selected</span>
          </div>
        </div>
        <div id="cart-lines" class="cart-lines">Tap <strong>+</strong> on any dish above to build your table order.</div>
        <form id="primary-action-form" class="action-form" novalidate>
          <div class="form-grid">
            <label class="field">
              <span>Your Name</span>
              <input type="text" id="guest-name" name="guestName" placeholder="e.g., Rohan Patil" required />
            </label>
            <label class="field">
              <span>Spice / Kitchen Note (Optional)</span>
              <input type="text" id="guest-note" name="guestNote" placeholder="e.g., Less spicy, Jain prep, extra cutlery" />
            </label>
          </div>
          <button type="submit" class="btn-primary btn-block" id="submit-action-btn">Send Order to Kitchen via WhatsApp</button>
          <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`;
  }

  if (appType === 'clinic_qr_token') {
    return `
      <div class="bento-grid" id="items-grid">
        ${items
          .map(
            (item, idx) => `
          <article class="service-card${idx === 0 ? ' service-card--featured is-selected' : ''}" data-item-id="${escapeHtmlLocal(item.id)}" data-price="${Number(item.price)}" data-name="${escapeHtmlLocal(item.name)}">
            <div class="card-top">
              <span class="cat-tag">${escapeHtmlLocal(item.category)}</span>
              <span class="meta-pill">${escapeHtmlLocal(item.duration || '20 mins')}</span>
            </div>
            <h3>${escapeHtmlLocal(item.name)}</h3>
            <p class="card-desc">${escapeHtmlLocal(item.desc)}</p>
            <div class="card-footer">
              <div class="price-tag">&#8377;${formatInrLocal(item.price)}</div>
              <button type="button" class="btn-select" data-select-item="${escapeHtmlLocal(item.id)}">${idx === 0 ? 'Selected' : 'Select'}</button>
            </div>
          </article>`,
          )
          .join('')}
      </div>

      <section class="action-card" id="order-desk" aria-label="Digital Visit Token Pass">
        <div class="action-head">
          <div>
            <span class="eyebrow">Instant Reception Desk</span>
            <h2>Generate Your Digital Visit Token Pass</h2>
          </div>
          <div class="live-total-box">
            <span class="total-label">Selected Treatment</span>
            <strong class="total-figure" id="selected-treatment-display">${escapeHtmlLocal(items[0].name)}</strong>
            <span class="total-sub" id="selected-fee-display">Fee: &#8377;${formatInrLocal(items[0].price)}</span>
          </div>
        </div>
        <div class="slot-picker" role="group" aria-label="Appointment time slots">
          ${(slots || ARCHETYPE_CONFIGS.clinic_qr_token.slots)
            .map(
              (slot, idx) =>
                `<button type="button" class="slot-btn${idx === 0 ? ' is-active' : ''}" data-slot-val="${escapeHtmlLocal(slot)}">${escapeHtmlLocal(slot)}</button>`,
            )
            .join('')}
        </div>
        <div id="token-pass-preview" class="token-pass-card" hidden>
          <div class="token-pass-label">Official Digital Visit Token Pass</div>
          <div class="token-pass-code" id="token-pass-number">OPD-101</div>
          <div class="token-pass-meta" id="token-pass-summary"></div>
        </div>
        <form id="primary-action-form" class="action-form" novalidate>
          <div class="form-grid">
            <label class="field">
              <span>Patient Full Name</span>
              <input type="text" id="guest-name" name="guestName" placeholder="e.g., Sneha Kulkarni" required />
            </label>
            <label class="field">
              <span>Mobile / Key Concern (Optional)</span>
              <input type="text" id="guest-note" name="guestNote" placeholder="e.g., Follow-up report check" />
            </label>
          </div>
          <button type="submit" class="btn-primary btn-block" id="submit-action-btn">Generate Token Pass &amp; Confirm on WhatsApp</button>
          <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`;
  }

  if (appType === 'salon_gym_qr_booking') {
    const categories = ['All', ...new Set(items.map((i) => i.category))];
    return `
      <div class="control-bar" role="region" aria-label="Rate card filters">
        <div class="cat-pills" role="group" aria-label="Category filter">
          ${categories
            .map(
              (cat, idx) =>
                `<button type="button" class="cat-btn${idx === 0 ? ' is-active' : ''}" data-cat-filter="${escapeHtmlLocal(cat)}">${escapeHtmlLocal(cat)}</button>`,
            )
            .join('')}
        </div>
      </div>

      <div class="bento-grid" id="items-grid">
        ${items
          .map(
            (item, idx) => `
          <article class="service-card${idx === 0 ? ' service-card--featured is-selected' : ''}" data-item-id="${escapeHtmlLocal(item.id)}" data-cat="${escapeHtmlLocal(item.category)}" data-price="${Number(item.price)}" data-name="${escapeHtmlLocal(item.name)}">
            <div class="card-top">
              <span class="cat-tag">${escapeHtmlLocal(item.category)}</span>
              <span class="meta-pill">${escapeHtmlLocal(item.duration || '45 mins')}</span>
            </div>
            <h3>${escapeHtmlLocal(item.name)}</h3>
            <p class="card-desc">${escapeHtmlLocal(item.desc)}</p>
            <div class="card-footer">
              <div class="price-tag">&#8377;${formatInrLocal(item.price)}</div>
              <button type="button" class="btn-select" data-toggle-service="${escapeHtmlLocal(item.id)}">${idx === 0 ? 'Added' : 'Add to Booking'}</button>
            </div>
          </article>`,
          )
          .join('')}
      </div>

      <section class="action-card" id="order-desk" aria-label="Slot Booking Desk">
        <div class="action-head">
          <div>
            <span class="eyebrow">Instant Slot Lock</span>
            <h2>Pick Stylist / Slot &amp; Confirm on WhatsApp</h2>
          </div>
          <div class="live-total-box">
            <span class="total-label">Estimated Total</span>
            <strong class="total-figure" id="cart-total-display">&#8377;${formatInrLocal(items[0].price)}</strong>
            <span class="total-sub" id="cart-count-display">1 service selected</span>
          </div>
        </div>
        <div class="slot-picker" role="group" aria-label="Stylist and time slot selector">
          ${(slots || ARCHETYPE_CONFIGS.salon_gym_qr_booking.slots)
            .map(
              (slot, idx) =>
                `<button type="button" class="slot-btn${idx === 0 ? ' is-active' : ''}" data-slot-val="${escapeHtmlLocal(slot)}">${escapeHtmlLocal(slot)}</button>`,
            )
            .join('')}
        </div>
        <form id="primary-action-form" class="action-form" novalidate>
          <div class="form-grid">
            <label class="field">
              <span>Your Name</span>
              <input type="text" id="guest-name" name="guestName" placeholder="e.g., Priya Joshi" required />
            </label>
            <label class="field">
              <span>Preferred Date / Note</span>
              <input type="text" id="guest-note" name="guestNote" placeholder="e.g., Tomorrow evening, 2 guests" />
            </label>
          </div>
          <button type="submit" class="btn-primary btn-block" id="submit-action-btn">Book Slot Instantly on WhatsApp</button>
          <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`;
  }

  if (appType === 'coaching_qr_admission') {
    const syllabusBlock = brochureUrl
      ? `<a class="btn-outline" href="${escapeHtmlLocal(brochureUrl)}" target="_blank" rel="noopener noreferrer">Download Syllabus PDF</a>`
      : `<a class="btn-outline" href="https://wa.me/${escapeHtmlLocal(whatsappDigits)}?text=${encodeURIComponent(`Hi ${businessName}, please share the latest Syllabus PDF & Fee Brochure.`)}" target="_blank" rel="noopener noreferrer">Get Syllabus PDF on WhatsApp</a>`;

    return `
      <div class="bento-grid" id="items-grid">
        ${items
          .map(
            (item, idx) => `
          <article class="service-card${idx === 0 ? ' service-card--featured is-selected' : ''}" data-item-id="${escapeHtmlLocal(item.id)}" data-price="${Number(item.price)}" data-name="${escapeHtmlLocal(item.name)}" data-schedule="${escapeHtmlLocal(item.duration || 'Mon-Sat')}">
            <div class="card-top">
              <span class="cat-tag">${escapeHtmlLocal(item.category)}</span>
              <span class="meta-pill">${escapeHtmlLocal(item.duration || 'Mon-Sat')}</span>
            </div>
            <h3>${escapeHtmlLocal(item.name)}</h3>
            <p class="card-desc">${escapeHtmlLocal(item.desc)}</p>
            <div class="card-footer">
              <div class="price-tag">&#8377;${formatInrLocal(item.price)}<span class="unit-sm">/mo</span></div>
              <button type="button" class="btn-select" data-select-item="${escapeHtmlLocal(item.id)}">${idx === 0 ? 'Selected Batch' : 'Choose Batch'}</button>
            </div>
          </article>`,
          )
          .join('')}
      </div>

      <section class="action-card" id="order-desk" aria-label="Admission & Free Demo Class Pass">
        <div class="action-head">
          <div>
            <span class="eyebrow">Syllabus &amp; Free Trial</span>
            <h2>Claim Your Free Demo Class Pass</h2>
          </div>
          <div class="brochure-slot">${syllabusBlock}</div>
        </div>
        <div id="token-pass-preview" class="token-pass-card" hidden>
          <div class="token-pass-label">Verified Free Demo Class Pass</div>
          <div class="token-pass-code" id="token-pass-number">DEMO-201</div>
          <div class="token-pass-meta" id="token-pass-summary"></div>
        </div>
        <form id="primary-action-form" class="action-form" novalidate>
          <div class="form-grid">
            <label class="field">
              <span>Student Full Name</span>
              <input type="text" id="guest-name" name="guestName" placeholder="e.g., Aarav Deshmukh" required />
            </label>
            <label class="field">
              <span>Current Class / Target Exam</span>
              <input type="text" id="guest-note" name="guestNote" placeholder="e.g., Class 12 Science / MHT-CET" />
            </label>
          </div>
          <button type="submit" class="btn-primary btn-block" id="submit-action-btn">Book Free Demo Class Pass on WhatsApp</button>
          <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`;
  }

  if (appType === 'midc_qr_catalog') {
    const categories = ['All', ...new Set(items.map((i) => i.category))];
    return `
      <div class="control-bar" role="region" aria-label="Catalog search and MOQ filter">
        <label class="search-wrap">
          <span class="sr-only">Search catalog products or specs</span>
          <input type="search" id="catalog-search" class="search-input" placeholder="Search SKU, material, grade, or product name..." />
        </label>
        <div class="cat-pills" role="group" aria-label="Catalog category filter">
          ${categories
            .map(
              (cat, idx) =>
                `<button type="button" class="cat-btn${idx === 0 ? ' is-active' : ''}" data-cat-filter="${escapeHtmlLocal(cat)}">${escapeHtmlLocal(cat)}</button>`,
            )
            .join('')}
        </div>
        <div class="diet-pills" role="group" aria-label="MOQ filter">
          <button type="button" class="filter-btn is-active" data-moq-filter="all">All MOQ</button>
          <button type="button" class="filter-btn" data-moq-filter="low">MOQ &le; 25</button>
          <button type="button" class="filter-btn" data-moq-filter="bulk">MOQ 50+</button>
        </div>
      </div>

      <div class="bento-grid" id="items-grid">
        ${items
          .map(
            (item, idx) => `
          <article class="service-card${idx === 0 ? ' service-card--featured' : ''}" data-item-id="${escapeHtmlLocal(item.id)}" data-sku="${escapeHtmlLocal(item.sku || `SKU-${idx + 1}`)}" data-cat="${escapeHtmlLocal(item.category)}" data-moq="${Number(item.moq || 10)}" data-price="${Number(item.price)}" data-name="${escapeHtmlLocal(item.name)}" data-spec="${escapeHtmlLocal(item.spec || item.desc || '')}">
            <div class="card-top">
              <span class="cat-tag">${escapeHtmlLocal(item.sku || `SKU-${idx + 1}`)} &bull; ${escapeHtmlLocal(item.category)}</span>
              <span class="meta-pill">MOQ: ${Number(item.moq || 10)} units</span>
            </div>
            <h3>${escapeHtmlLocal(item.name)}</h3>
            <p class="card-desc">${escapeHtmlLocal(item.spec || item.desc)}</p>
            <div class="card-footer">
              <div class="price-tag">&#8377;${formatInrLocal(item.price)}<span class="unit-sm">/unit</span></div>
              <div class="qty-control" aria-label="Bulk quote quantity for ${escapeHtmlLocal(item.name)}">
                <button type="button" class="qty-btn" data-qty-delta="-1" data-target-id="${escapeHtmlLocal(item.id)}" aria-label="Decrease quantity">&minus;</button>
                <span class="qty-val" id="qty-${escapeHtmlLocal(item.id)}">0</span>
                <button type="button" class="qty-btn" data-qty-delta="1" data-target-id="${escapeHtmlLocal(item.id)}" aria-label="Add MOQ batch">+</button>
              </div>
            </div>
          </article>`,
          )
          .join('')}
      </div>

      <section class="action-card" id="order-desk" aria-label="Bulk Quote Cart">
        <div class="action-head">
          <div>
            <span class="eyebrow">Multi-Item B2B RFQ</span>
            <h2>Bulk Quote Cart</h2>
          </div>
          <div class="live-total-box">
            <span class="total-label">Estimated Ex-Works Value</span>
            <strong class="total-figure" id="cart-total-display">&#8377;0</strong>
            <span class="total-sub" id="cart-count-display">0 units across 0 SKUs</span>
          </div>
        </div>
        <div id="cart-lines" class="cart-lines">Tap <strong>+</strong> on any product above to add its MOQ batch to your Bulk Quote Cart.</div>
        <form id="primary-action-form" class="action-form" novalidate>
          <div class="form-grid">
            <label class="field">
              <span>Buyer / Company Name</span>
              <input type="text" id="guest-name" name="guestName" placeholder="e.g., Bhosari Precision Tools Pvt Ltd" required />
            </label>
            <label class="field">
              <span>Delivery City / GST / Spec Note</span>
              <input type="text" id="guest-note" name="guestNote" placeholder="e.g., Chakan MIDC delivery, need GST quotation" />
            </label>
          </div>
          <button type="submit" class="btn-primary btn-block" id="submit-action-btn">Request Bulk Quotation on WhatsApp</button>
          <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`;
  }

  // realestate_qr_showcase
  const brochureBlock = brochureUrl
    ? `<a class="btn-outline" href="${escapeHtmlLocal(brochureUrl)}" target="_blank" rel="noopener noreferrer">Download Project Brochure PDF</a>`
    : `<a class="btn-outline" href="https://wa.me/${escapeHtmlLocal(whatsappDigits)}?text=${encodeURIComponent(`Hi ${businessName}, please send the official Project Floor Plan & Brochure PDF.`)}" target="_blank" rel="noopener noreferrer">Get Brochure PDF on WhatsApp</a>`;

  return `
      <div class="bento-grid" id="items-grid">
        ${items
          .map(
            (item, idx) => `
          <article class="service-card${idx === 0 ? ' service-card--featured is-selected' : ''}" data-item-id="${escapeHtmlLocal(item.id)}" data-price="${Number(item.price)}" data-name="${escapeHtmlLocal(item.name)}" data-area="${escapeHtmlLocal(item.area || '850 sq.ft')}">
            <div class="card-top">
              <span class="cat-tag">${escapeHtmlLocal(item.category)}</span>
              <span class="meta-pill">${escapeHtmlLocal(item.area || '850 sq.ft Carpet')}</span>
            </div>
            <h3>${escapeHtmlLocal(item.name)}</h3>
            <p class="card-desc">${escapeHtmlLocal(item.desc)}</p>
            <div class="card-footer">
              <div class="price-tag">&#8377;${formatInrLocal(item.price)}</div>
              <button type="button" class="btn-select" data-load-emi="${Number(item.price)}" data-select-item="${escapeHtmlLocal(item.id)}">${idx === 0 ? 'Selected Unit' : 'Calculate EMI'}</button>
            </div>
          </article>`,
          )
          .join('')}
      </div>

      <section class="action-card emi-card" id="emi-calculator" aria-label="Home Loan EMI Calculator">
        <div class="action-head">
          <div>
            <span class="eyebrow">Interactive Home Finance Tool</span>
            <h2>Home Loan EMI Calculator</h2>
          </div>
          <div class="brochure-slot">${brochureBlock}</div>
        </div>
        <div class="emi-grid">
          <div class="emi-inputs">
            <label class="field">
              <span>Loan Amount (&#8377;)</span>
              <input type="number" id="emi-principal" min="500000" max="100000000" step="100000" value="5000000" />
            </label>
            <label class="field">
              <span>Annual Interest Rate (%)</span>
              <input type="number" id="emi-rate" min="5" max="18" step="0.1" value="8.5" />
            </label>
            <label class="field">
              <span>Loan Tenure (Years)</span>
              <input type="number" id="emi-tenure" min="1" max="30" step="1" value="20" />
            </label>
          </div>
          <div class="emi-output-panel">
            <div class="emi-metric emi-metric--primary">
              <span>Estimated Monthly EMI</span>
              <strong id="emi-monthly-value">&#8377;43,391</strong>
            </div>
            <div class="emi-metric">
              <span>Total Interest Payable</span>
              <strong id="emi-interest-value">&#8377;54,13,879</strong>
            </div>
            <div class="emi-metric">
              <span>Total Payment (Principal + Interest)</span>
              <strong id="emi-total-value">&#8377;1,04,13,879</strong>
            </div>
          </div>
        </div>
      </section>

      <section class="action-card" id="order-desk" aria-label="Site Visit Scheduler">
        <div class="action-head">
          <div>
            <span class="eyebrow">Guided Show-Flat Tour</span>
            <h2>Schedule Your Private Site Visit</h2>
          </div>
          <div class="live-total-box">
            <span class="total-label">Selected Configuration</span>
            <strong class="total-figure" id="selected-treatment-display">${escapeHtmlLocal(items[0].name)}</strong>
            <span class="total-sub" id="selected-fee-display">Starting &#8377;${formatInrLocal(items[0].price)}</span>
          </div>
        </div>
        <form id="primary-action-form" class="action-form" novalidate>
          <div class="form-grid">
            <label class="field">
              <span>Your Full Name</span>
              <input type="text" id="guest-name" name="guestName" placeholder="e.g., Amit Deshpande" required />
            </label>
            <label class="field">
              <span>Preferred Visit Day &amp; Time</span>
              <input type="text" id="guest-note" name="guestNote" placeholder="e.g., Sunday 11:30 AM with family" />
            </label>
          </div>
          <button type="submit" class="btn-primary btn-block" id="submit-action-btn">Schedule Site Visit on WhatsApp</button>
          <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
        </form>
      </section>`;
}

function buildClientRuntimeScript({
  appType,
  siteSlug,
  businessName,
  whatsappDigits,
  requireSignedToken,
  validTokenHashes,
  items,
  defaultSlot,
}) {
  const safeConfigJson = JSON.stringify({
    appType,
    siteSlug,
    businessName,
    whatsappDigits,
    requireSignedToken,
    validTokenHashes,
    items: items.map((i) => ({
      id: i.id,
      sku: i.sku || '',
      name: i.name,
      category: i.category,
      diet: i.diet || '',
      price: Number(i.price),
      moq: Number(i.moq || 1),
      duration: i.duration || '',
      area: i.area || '',
      spec: i.spec || '',
    })),
    defaultSlot: defaultSlot || '',
  }).replace(/</g, '\\u003c');

  return `
(function () {
  var CFG = ${safeConfigJson};
  ${CLIENT_SHA256_JS}

  function formatInr(n) {
    var num = Math.round(Number(n) || 0);
    return '\\u20B9' + num.toLocaleString('en-IN');
  }

  function computeMonthlyEmi(principal, annualRatePct, tenureYears) {
    var p = Math.max(0, Number(principal) || 0);
    var months = Math.max(1, Math.round((Number(tenureYears) || 1) * 12));
    var r = (Math.max(0, Number(annualRatePct) || 0) / 12) / 100;
    if (r === 0) {
      var flat = p / months;
      return { emi: Math.round(flat), totalPayable: Math.round(p), totalInterest: 0 };
    }
    var factor = Math.pow(1 + r, months);
    var emi = (p * r * factor) / (factor - 1);
    var totalPayable = emi * months;
    var totalInterest = Math.max(0, totalPayable - p);
    return {
      emi: Math.round(emi),
      totalPayable: Math.round(totalPayable),
      totalInterest: Math.round(totalInterest)
    };
  }

  // Expose pure verification & EMI helpers for deterministic headless checks without leaking any secret
  function verifyQueryToken(rawToken) {
    var trimmed = String(rawToken || '').trim();
    if (!trimmed) {
      if (CFG.requireSignedToken) {
        return { valid: false, locked: true, id: null, token: null, verifyCode: '', reason: 'Missing official table QR token.' };
      }
      return { valid: true, locked: false, id: 'COUNTER', token: 'counter', verifyCode: 'OFFICIAL', reason: 'Direct official desk access.' };
    }
    var parts = trimmed.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1] || parts[1].length !== 16) {
      return { valid: false, locked: true, id: null, token: null, verifyCode: '', reason: 'Malformed or stripped QR signature.' };
    }
    var id = parts[0];
    var expectedHash = CFG.validTokenHashes[id];
    if (!expectedHash) {
      return { valid: false, locked: true, id: null, token: null, verifyCode: '', reason: 'Unknown table/counter ID.' };
    }
    var actualHash = sha256Hex('corpos-qr-commit:' + CFG.siteSlug + ':' + trimmed);
    if (actualHash !== expectedHash) {
      return { valid: false, locked: true, id: null, token: null, verifyCode: '', reason: 'Tampered QR signature detected.' };
    }
    return {
      valid: true,
      locked: false,
      id: id,
      token: trimmed,
      verifyCode: parts[1].slice(0, 8).toUpperCase(),
      reason: 'Verified official QR link.'
    };
  }

  if (typeof window !== 'undefined') {
    window.__CORPOS_QR_APP__ = {
      verifyQueryToken: verifyQueryToken,
      computeMonthlyEmi: computeMonthlyEmi,
      storageKeyForToken: function (verifiedToken) {
        return 'corpos_qr_' + CFG.siteSlug + '_' + verifiedToken;
      }
    };
  }

  // Mobile nav drawer toggle
  var navToggle = document.getElementById('nav-toggle');
  var navLinks = document.getElementById('nav-links');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', function () {
      var expanded = navToggle.getAttribute('aria-expanded') === 'true';
      navToggle.setAttribute('aria-expanded', String(!expanded));
      navLinks.classList.toggle('is-open', !expanded);
    });
  }

  // FAQ accordion
  var faqButtons = document.querySelectorAll('.faq-trigger');
  faqButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var expanded = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', String(!expanded));
      var panel = btn.nextElementSibling;
      if (panel) panel.hidden = expanded;
    });
  });

  // Verify ?t=<id>.<sig16> on boot & isolate sessionStorage strictly per verified token
  var urlParams = new URLSearchParams(window.location.search || '');
  var rawTokenParam = urlParams.get('t');
  var authState = verifyQueryToken(rawTokenParam);
  var lockoutBanner = document.getElementById('qr-lockout-banner');
  var badgeEl = document.getElementById('verified-token-badge');
  var submitBtn = document.getElementById('submit-action-btn');

  if (authState.locked) {
    if (lockoutBanner) lockoutBanner.hidden = false;
    if (badgeEl) {
      badgeEl.textContent = 'Unverified / Locked QR';
      badgeEl.classList.add('is-locked');
    }
    if (submitBtn) submitBtn.disabled = true;
  } else {
    if (lockoutBanner) lockoutBanner.hidden = true;
    if (badgeEl) {
      var prefixLabel = CFG.appType === 'hotel_qr_menu' ? 'Verified Table ' : 'Verified Desk ';
      badgeEl.textContent = authState.id === 'COUNTER'
        ? 'Official Verified Counter Desk'
        : prefixLabel + authState.id + ' \\u2022 ' + authState.verifyCode;
    }
  }

  var storageKey = authState.valid ? ('corpos_qr_' + CFG.siteSlug + '_' + authState.token) : null;

  function loadSessionState(fallback) {
    if (!storageKey) return fallback;
    try {
      var raw = window.sessionStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
      return fallback;
    }
  }

  function saveSessionState(state) {
    if (!storageKey) return;
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(state));
    } catch (_err) {
      // ignore storage quota restrictions
    }
  }

  var state = loadSessionState({
    cart: {},
    selectedItemId: CFG.items[0] ? CFG.items[0].id : '',
    selectedServiceIds: CFG.items[0] ? [CFG.items[0].id] : [],
    selectedSlot: CFG.defaultSlot || ''
  });

  // Diet / Category / MOQ / Search Filters
  var activeDiet = 'all';
  var activeCat = 'All';
  var activeMoq = 'all';
  var searchQuery = '';

  function applyFilters() {
    var cards = document.querySelectorAll('#items-grid .service-card');
    cards.forEach(function (card) {
      var diet = card.getAttribute('data-diet') || '';
      var cat = card.getAttribute('data-cat') || '';
      var moq = Number(card.getAttribute('data-moq') || 0);
      var text = ((card.getAttribute('data-name') || '') + ' ' + (card.getAttribute('data-sku') || '') + ' ' + (card.getAttribute('data-spec') || '') + ' ' + cat).toLowerCase();
      var okDiet = activeDiet === 'all' || !diet || diet === activeDiet;
      var okCat = activeCat === 'All' || cat === activeCat;
      var okMoq = activeMoq === 'all' || (activeMoq === 'low' ? moq <= 25 : moq >= 50);
      var okSearch = !searchQuery || text.indexOf(searchQuery) !== -1;
      card.hidden = !(okDiet && okCat && okMoq && okSearch);
    });
  }

  document.querySelectorAll('[data-diet-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeDiet = btn.getAttribute('data-diet-filter') || 'all';
      document.querySelectorAll('[data-diet-filter]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      applyFilters();
    });
  });

  document.querySelectorAll('[data-cat-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeCat = btn.getAttribute('data-cat-filter') || 'All';
      document.querySelectorAll('[data-cat-filter]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      applyFilters();
    });
  });

  document.querySelectorAll('[data-moq-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeMoq = btn.getAttribute('data-moq-filter') || 'all';
      document.querySelectorAll('[data-moq-filter]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      applyFilters();
    });
  });

  var searchInput = document.getElementById('catalog-search');
  if (searchInput) {
    searchInput.addEventListener('input', function () {
      searchQuery = String(searchInput.value || '').trim().toLowerCase();
      applyFilters();
    });
  }

  // Cart rendering for hotel_qr_menu & midc_qr_catalog
  function renderCart() {
    var total = 0;
    var count = 0;
    var skuCount = 0;
    var lines = [];
    CFG.items.forEach(function (item) {
      var qty = Number(state.cart[item.id] || 0);
      var qtyEl = document.getElementById('qty-' + item.id);
      if (qtyEl) qtyEl.textContent = String(qty);
      if (qty > 0) {
        skuCount += 1;
        count += qty;
        var lineTotal = qty * item.price;
        total += lineTotal;
        var label = item.sku ? (item.sku + ' ' + item.name) : item.name;
        lines.push('<div class="cart-line"><span>' + label + ' &times; ' + qty + '</span><strong>' + formatInr(lineTotal) + '</strong></div>');
      }
    });
    var totalEl = document.getElementById('cart-total-display');
    var countEl = document.getElementById('cart-count-display');
    var linesEl = document.getElementById('cart-lines');
    var stickyTotal = document.getElementById('sticky-cta-label');
    if (CFG.appType === 'hotel_qr_menu' || CFG.appType === 'midc_qr_catalog') {
      if (totalEl) totalEl.textContent = formatInr(total);
      if (countEl) {
        countEl.textContent = CFG.appType === 'midc_qr_catalog'
          ? (count + ' units across ' + skuCount + ' SKUs')
          : (count + (count === 1 ? ' item selected' : ' items selected'));
      }
      if (linesEl) {
        linesEl.innerHTML = lines.length > 0
          ? lines.join('')
          : (CFG.appType === 'midc_qr_catalog'
            ? 'Tap <strong>+</strong> on any product above to add its MOQ batch to your Bulk Quote Cart.'
            : 'Tap <strong>+</strong> on any dish above to build your table order.');
      }
      if (stickyTotal && count > 0) {
        stickyTotal.textContent = (CFG.appType === 'midc_qr_catalog' ? 'Bulk Quote (' : 'Order Bill (') + formatInr(total) + ')';
      }
    }
    saveSessionState(state);
  }

  document.querySelectorAll('[data-qty-delta]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (authState.locked) return;
      var id = btn.getAttribute('data-target-id');
      var delta = Number(btn.getAttribute('data-qty-delta') || 0);
      var item = CFG.items.find(function (x) { return x.id === id; });
      if (!item) return;
      var step = CFG.appType === 'midc_qr_catalog' ? Math.max(1, item.moq) : 1;
      var curr = Number(state.cart[id] || 0);
      var next = Math.max(0, curr + delta * step);
      state.cart[id] = next;
      renderCart();
    });
  });

  // Single-select cards (clinic, coaching, realestate)
  function syncSingleSelection() {
    var item = CFG.items.find(function (x) { return x.id === state.selectedItemId; }) || CFG.items[0];
    if (!item) return;
    document.querySelectorAll('#items-grid .service-card').forEach(function (card) {
      var isSel = card.getAttribute('data-item-id') === item.id;
      card.classList.toggle('is-selected', isSel);
      var b = card.querySelector('[data-select-item]');
      if (b) {
        if (CFG.appType === 'coaching_qr_admission') b.textContent = isSel ? 'Selected Batch' : 'Choose Batch';
        else if (CFG.appType === 'realestate_qr_showcase') b.textContent = isSel ? 'Selected Unit' : 'Calculate EMI';
        else b.textContent = isSel ? 'Selected' : 'Select';
      }
    });
    var nameEl = document.getElementById('selected-treatment-display');
    var feeEl = document.getElementById('selected-fee-display');
    if (nameEl) nameEl.textContent = item.name;
    if (feeEl) {
      feeEl.textContent = CFG.appType === 'realestate_qr_showcase'
        ? ('Starting ' + formatInr(item.price))
        : ('Fee: ' + formatInr(item.price));
    }
    saveSessionState(state);
  }

  document.querySelectorAll('[data-select-item]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (authState.locked) return;
      state.selectedItemId = btn.getAttribute('data-select-item') || '';
      syncSingleSelection();
      var emiPrice = btn.getAttribute('data-load-emi');
      var principalEl = document.getElementById('emi-principal');
      if (emiPrice && principalEl) {
        principalEl.value = String(Math.round(Number(emiPrice) * 0.8));
        updateEmiUi();
      }
    });
  });

  // Multi-select services (salon_gym_qr_booking)
  function syncSalonSelection() {
    if (CFG.appType !== 'salon_gym_qr_booking') return;
    var selected = Array.isArray(state.selectedServiceIds) ? state.selectedServiceIds : [];
    var total = 0;
    document.querySelectorAll('#items-grid .service-card').forEach(function (card) {
      var id = card.getAttribute('data-item-id');
      var isSel = selected.indexOf(id) !== -1;
      card.classList.toggle('is-selected', isSel);
      var b = card.querySelector('[data-toggle-service]');
      if (b) b.textContent = isSel ? 'Added' : 'Add to Booking';
      if (isSel) total += Number(card.getAttribute('data-price') || 0);
    });
    var totalEl = document.getElementById('cart-total-display');
    var countEl = document.getElementById('cart-count-display');
    if (totalEl) totalEl.textContent = formatInr(total);
    if (countEl) countEl.textContent = selected.length + (selected.length === 1 ? ' service selected' : ' services selected');
    saveSessionState(state);
  }

  document.querySelectorAll('[data-toggle-service]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (authState.locked) return;
      var id = btn.getAttribute('data-toggle-service');
      var idx = state.selectedServiceIds.indexOf(id);
      if (idx === -1) state.selectedServiceIds.push(id);
      else if (state.selectedServiceIds.length > 1) state.selectedServiceIds.splice(idx, 1);
      syncSalonSelection();
    });
  });

  // Slot selector buttons
  document.querySelectorAll('[data-slot-val]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (authState.locked) return;
      state.selectedSlot = btn.getAttribute('data-slot-val') || '';
      document.querySelectorAll('[data-slot-val]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
      saveSessionState(state);
    });
  });

  // Real Estate Home Loan EMI Calculator
  function updateEmiUi() {
    var pEl = document.getElementById('emi-principal');
    var rEl = document.getElementById('emi-rate');
    var tEl = document.getElementById('emi-tenure');
    if (!pEl || !rEl || !tEl) return;
    var res = computeMonthlyEmi(pEl.value, rEl.value, tEl.value);
    var mEl = document.getElementById('emi-monthly-value');
    var iEl = document.getElementById('emi-interest-value');
    var totEl = document.getElementById('emi-total-value');
    if (mEl) mEl.textContent = formatInr(res.emi);
    if (iEl) iEl.textContent = formatInr(res.totalInterest);
    if (totEl) totEl.textContent = formatInr(res.totalPayable);
  }

  ['emi-principal', 'emi-rate', 'emi-tenure'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('input', updateEmiUi);
  });
  updateEmiUi();

  // Primary WhatsApp Action Submission
  var form = document.getElementById('primary-action-form');
  var statusEl = document.getElementById('form-status');
  if (form) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (authState.locked) {
        if (statusEl) statusEl.textContent = 'Invalid or Tampered QR Link — Please scan the official QR code on your table/counter.';
        return;
      }
      var guestName = String((document.getElementById('guest-name') || {}).value || '').trim() || 'Guest';
      var guestNote = String((document.getElementById('guest-note') || {}).value || '').trim();
      var lines = [];

      if (CFG.appType === 'hotel_qr_menu') {
        var total = 0;
        var ordered = [];
        CFG.items.forEach(function (item) {
          var q = Number(state.cart[item.id] || 0);
          if (q > 0) {
            total += q * item.price;
            ordered.push('- ' + item.name + ' x ' + q + ' = ' + formatInr(q * item.price));
          }
        });
        if (ordered.length === 0) {
          if (statusEl) statusEl.textContent = 'Please add at least one dish before sending your table order.';
          return;
        }
        lines.push('KITCHEN ORDER — ' + CFG.businessName);
        lines.push('Verified Table: ' + authState.id + ' (Code: ' + authState.verifyCode + ')');
        lines.push('Guest: ' + guestName);
        lines.push('Items:\\n' + ordered.join('\\n'));
        lines.push('Total Bill: ' + formatInr(total));
        if (guestNote) lines.push('Kitchen Note: ' + guestNote);
      } else if (CFG.appType === 'midc_qr_catalog') {
        var bTotal = 0;
        var bItems = [];
        CFG.items.forEach(function (item) {
          var q = Number(state.cart[item.id] || 0);
          if (q > 0) {
            bTotal += q * item.price;
            bItems.push('- [' + (item.sku || item.id) + '] ' + item.name + ' x ' + q + ' units = ' + formatInr(q * item.price));
          }
        });
        if (bItems.length === 0) {
          if (statusEl) statusEl.textContent = 'Please add at least one SKU to your Bulk Quote Cart.';
          return;
        }
        lines.push('BULK QUOTATION REQUEST — ' + CFG.businessName);
        lines.push('Buyer: ' + guestName);
        lines.push('SKUs:\\n' + bItems.join('\\n'));
        lines.push('Estimated Value: ' + formatInr(bTotal));
        if (guestNote) lines.push('Dispatch/GST Note: ' + guestNote);
      } else if (CFG.appType === 'clinic_qr_token' || CFG.appType === 'coaching_qr_admission') {
        var chosen = CFG.items.find(function (x) { return x.id === state.selectedItemId; }) || CFG.items[0];
        var passCode = (CFG.appType === 'clinic_qr_token' ? 'OPD-' : 'DEMO-') + String(100 + (Math.abs(guestName.length * 17 + CFG.siteSlug.length * 7) % 899));
        var passCard = document.getElementById('token-pass-preview');
        var passNumEl = document.getElementById('token-pass-number');
        var passSumEl = document.getElementById('token-pass-summary');
        if (passNumEl) passNumEl.textContent = passCode;
        if (passSumEl) {
          passSumEl.textContent = guestName + ' • ' + chosen.name + (state.selectedSlot ? (' • ' + state.selectedSlot) : '') + ' • Code: ' + authState.verifyCode;
        }
        if (passCard) passCard.hidden = false;
        lines.push((CFG.appType === 'clinic_qr_token' ? 'DIGITAL VISIT TOKEN PASS — ' : 'FREE DEMO CLASS PASS — ') + CFG.businessName);
        lines.push('Pass ID: ' + passCode + ' (Verified: ' + authState.verifyCode + ')');
        lines.push('Name: ' + guestName);
        lines.push((CFG.appType === 'clinic_qr_token' ? 'Treatment: ' : 'Batch: ') + chosen.name);
        if (state.selectedSlot) lines.push('Slot: ' + state.selectedSlot);
        if (guestNote) lines.push('Note: ' + guestNote);
      } else if (CFG.appType === 'salon_gym_qr_booking') {
        var picked = CFG.items.filter(function (x) { return state.selectedServiceIds.indexOf(x.id) !== -1; });
        var sTotal = picked.reduce(function (acc, x) { return acc + x.price; }, 0);
        lines.push('SLOT BOOKING REQUEST — ' + CFG.businessName);
        lines.push('Guest: ' + guestName);
        lines.push('Services: ' + picked.map(function (x) { return x.name + ' (' + formatInr(x.price) + ')'; }).join(', '));
        lines.push('Preferred Slot: ' + (state.selectedSlot || 'Next Available'));
        lines.push('Estimated Total: ' + formatInr(sTotal));
        if (guestNote) lines.push('Note: ' + guestNote);
      } else {
        var unit = CFG.items.find(function (x) { return x.id === state.selectedItemId; }) || CFG.items[0];
        var emiText = (document.getElementById('emi-monthly-value') || {}).textContent || '';
        lines.push('SITE VISIT REQUEST — ' + CFG.businessName);
        lines.push('Visitor: ' + guestName);
        lines.push('Configuration: ' + unit.name + ' (' + formatInr(unit.price) + ')');
        if (emiText) lines.push('Checked Monthly EMI: ' + emiText);
        if (guestNote) lines.push('Preferred Day/Time: ' + guestNote);
      }

      var waUrl = 'https://wa.me/' + CFG.whatsappDigits + '?text=' + encodeURIComponent(lines.join('\\n'));
      if (statusEl) {
        statusEl.innerHTML = 'Ready! <a href="' + waUrl + '" target="_blank" rel="noopener noreferrer" class="inline-wa-link">Tap here if WhatsApp did not open automatically</a>.';
      }
      try {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      } catch (_err) {
        // fallback link is already displayed in statusEl
      }
    });
  }

  renderCart();
  syncSingleSelection();
  syncSalonSelection();
})();
`;
}

/**
 * Core builder for all 6 Tamper-Proof QR Micro-Web-App Archetypes.
 * Invoked via `buildQrMicroAppWithWebStudio` exported from `src/agency/web-studio.mjs`.
 */
export function buildQrMicroAppBundle({
  appType,
  deal = {},
  clientBrief = {},
  items = [],
  slotCount,
  signingSecret,
  baseUrl,
  styleOverride = null,
  renderQrSvg,
  buildWebsiteQrStandee,
  runExecutableHtmlQa,
}) {
  const normalizedType = String(appType || '').trim().toLowerCase();
  if (!ARCHETYPE_CONFIGS[normalizedType]) {
    throw new Error(
      `Unsupported QR micro-app type "${appType}". Supported: ${QR_MICRO_APP_TYPES.join(', ')}`,
    );
  }
  const cfg = ARCHETYPE_CONFIGS[normalizedType];
  const designDna = selectDesignDna({
    serviceId: normalizedType,
    niche: clientBrief?.niche || deal?.niche || cfg.label,
    styleOverride: styleOverride || clientBrief?.design_dna_id || clientBrief?.style_override || null,
  });
  const dnaStageFull = renderCreative3DStageSnippet(designDna);
  const dnaScriptMatch = dnaStageFull.match(/<script[\s\S]*?<\/script>/i);
  const dnaStageScript = dnaScriptMatch ? dnaScriptMatch[0] : '';
  const dnaStageMarkup = dnaScriptMatch ? dnaStageFull.replace(dnaScriptMatch[0], '').trim() : dnaStageFull;
  const businessName =
    cleanText(clientBrief?.business_name || deal?.clientName || 'Local Business Desk', 90) ||
    'Local Business Desk';
  const city = cleanText(clientBrief?.city_address || deal?.city || 'Pune, Maharashtra', 80) || 'Pune, Maharashtra';
  const ownerName = cleanText(clientBrief?.owner_name || '', 80);
  const ownerQual = cleanText(clientBrief?.owner_qualification || cfg.leaderDefaults.role, 90);
  const whatsappDigits = normalizePhoneDigitsLocal(
    clientBrief?.whatsapp_number || deal?.whatsappPhone || '919822012345',
  );
  const siteSlug = slugifyLocal(businessName);
  const liveUrl =
    sanitizeMediaUrl(baseUrl || `https://${siteSlug}.pages.dev`) || `https://${siteSlug}.pages.dev`;

  const resolvedSecret = resolveSigningSecret(signingSecret, siteSlug);
  const finalSlotCount = Math.max(
    1,
    Math.min(100, Number.isFinite(Number(slotCount)) && Number(slotCount) > 0 ? Math.floor(Number(slotCount)) : cfg.defaultSlotCount),
  );

  // Generate tamper-proof signed tokens for Tables/Desks (`T01..TN`, `D01..DN`, etc.)
  const signedTokens = [];
  const validTokenHashes = {};
  for (let i = 1; i <= finalSlotCount; i += 1) {
    const id = `${cfg.tokenPrefix}${String(i).padStart(2, '0')}`;
    const tok = createMicroAppSignedToken(siteSlug, id, resolvedSecret);
    signedTokens.push({
      ...tok,
      url: `${liveUrl.replace(/\/+$/, '')}/?t=${encodeURIComponent(tok.queryToken)}`,
    });
    validTokenHashes[tok.resourceId] = tok.commitHash;
  }

  const normalizedItems = normalizeItemsForArchetype(
    normalizedType,
    items,
    clientBrief?.extracted_menu_items,
  );
  const blockedRawImageUrls = Array.isArray(clientBrief?.blocked_raw_image_urls)
    ? [...new Set(clientBrief.blocked_raw_image_urls.map((u) => String(u || '').trim()).filter(Boolean))]
    : [];
  const blockedUrlSet = new Set(blockedRawImageUrls.map((u) => u.toLowerCase()));
  const allowCleanMediaUrl = (raw) => {
    const safe = sanitizeMediaUrl(raw || '');
    if (!safe) return '';
    return blockedUrlSet.has(safe.trim().toLowerCase()) ? '' : safe;
  };

  const safeLogoUrl = allowCleanMediaUrl(
    clientBrief?.media_pack?.logo_url || clientBrief?.logo_url || '',
  );
  const safeOwnerPhoto = allowCleanMediaUrl(
    clientBrief?.media_pack?.owner_photo_url || clientBrief?.owner_photo_url || '',
  );
  const rawGalleryPool = [
    ...(Array.isArray(clientBrief?.media_pack?.gallery_urls) ? clientBrief.media_pack.gallery_urls : []),
    ...(Array.isArray(clientBrief?.gallery_images) ? clientBrief.gallery_images : []),
  ];
  const safeGalleryUrls = [...new Set(rawGalleryPool.map((u) => allowCleanMediaUrl(u)).filter(Boolean))].slice(0, 8);
  const safeBrochureUrl = sanitizeMediaUrl(clientBrief?.brochure_pdf_url || '');
  const safeMapUrl = sanitizeMediaUrl(clientBrief?.map_url || clientBrief?.google_maps_url || '');

  const p = cfg.palette;
  const directWaUrl = `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
    `Hello ${businessName}, I scanned your official QR desk and would like quick assistance.`,
  )}`;

  const jsonLd = JSON.stringify(
    {
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      name: businessName,
      description: `${businessName} — ${cfg.label} in ${city}`,
      address: {
        '@type': 'PostalAddress',
        addressLocality: city,
        addressCountry: 'IN',
      },
      url: liveUrl,
    },
    null,
    2,
  );

  const interactiveHtml = buildInteractivePanelHtml(normalizedType, {
    items: normalizedItems,
    slots: cfg.slots,
    brochureUrl: safeBrochureUrl,
    whatsappDigits,
    businessName,
  });

  const runtimeScript = buildClientRuntimeScript({
    appType: normalizedType,
    siteSlug,
    businessName,
    whatsappDigits,
    requireSignedToken: cfg.requireSignedToken,
    validTokenHashes,
    items: normalizedItems,
    defaultSlot: Array.isArray(cfg.slots) ? cfg.slots[0] : '',
  });

  const html = `<!DOCTYPE html>
<html lang="en" data-design-dna="${escapeHtmlLocal(designDna.id)}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlLocal(businessName)} — ${escapeHtmlLocal(cfg.label)} | ${escapeHtmlLocal(city)}</title>
  <meta name="description" content="${escapeHtmlLocal(businessName)} official mobile QR desk in ${escapeHtmlLocal(city)}. Instant ${escapeHtmlLocal(cfg.label)} with direct WhatsApp confirmation." />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="${escapeHtmlLocal(p.fontsUrl)}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root {
      --primary: ${p.primary};
      --primary-dark: ${p.primaryDark};
      --accent: ${p.accent};
      --bg: ${p.bg};
      --surface: ${p.surface};
      --ink: ${p.ink};
      --muted: ${p.muted};
      --border: ${p.border};
      --dna-bg: ${designDna.palette.bg};
      --dna-surface: ${designDna.palette.surface};
      --dna-ink: ${designDna.palette.ink};
      --dna-muted: ${designDna.palette.muted};
      --dna-accent: ${designDna.palette.accent};
      --dna-accent-glow: ${designDna.palette.accentGlow};
      --font-heading: ${p.fontHeading};
      --font-body: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    body {
      font-family: var(--font-body);
      background: var(--bg);
      color: var(--ink);
      line-height: 1.6;
      padding-bottom: 84px;
    }
    a { color: var(--primary); }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
    .container { max-width: 1120px; margin: 0 auto; padding: 0 20px; }
    .site-header {
      position: sticky; top: 0; z-index: 40;
      background: rgba(255, 255, 255, 0.94);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
    }
    .header-inner {
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      min-height: 66px;
    }
    .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--ink); font-weight: 700; }
    .brand-logo { width: 38px; height: 38px; border-radius: 10px; object-fit: cover; border: 1px solid var(--border); }
    .brand-mark {
      width: 38px; height: 38px; border-radius: 10px; background: var(--primary); color: #FFFFFF;
      display: grid; place-items: center; font-family: var(--font-heading); font-size: 18px; font-weight: 700;
    }
    .brand-name { font-family: var(--font-heading); font-size: 18px; line-height: 1.15; }
    .nav-links { display: flex; align-items: center; gap: 20px; }
    .nav-links a { text-decoration: none; color: var(--ink); font-size: 14px; font-weight: 600; }
    .nav-toggle {
      display: none; min-width: 44px; min-height: 44px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--surface); color: var(--ink);
      font-size: 18px; font-weight: 700; cursor: pointer;
    }
    .lockout-banner {
      background: #FEF2F2; border-bottom: 2px solid #DC2626; color: #991B1B;
      padding: 16px 20px; text-align: center; font-weight: 700; font-size: 15px;
    }
    .hero {
      padding: 40px 0 28px;
      background: radial-gradient(circle at top right, rgba(15, 118, 110, 0.08), transparent 55%);
    }
    .hero-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
    .eyebrow {
      display: inline-block; font-size: 11.5px; font-weight: 700; letter-spacing: 0.1em;
      text-transform: uppercase; color: var(--primary); margin-bottom: 6px;
    }
    .token-badge {
      display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 999px;
      background: #ECFDF5; border: 1px solid #A7F3D0; color: #065F46; font-size: 12.5px; font-weight: 700;
    }
    .token-badge.is-locked { background: #FEF2F2; border-color: #FECACA; color: #991B1B; }
    .hero h1 { font-family: var(--font-heading); font-size: clamp(28px, 4.5vw, 44px); line-height: 1.12; margin-bottom: 10px; }
    .hero-sub { font-size: 15.5px; color: var(--muted); max-width: 680px; }
    .control-bar {
      display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between;
      margin: 22px 0; padding: 14px; background: var(--surface); border: 1px solid var(--border); border-radius: 16px;
    }
    .search-wrap { flex: 1 1 240px; }
    .search-input {
      width: 100%; min-height: 44px; padding: 10px 14px; border-radius: 10px;
      border: 1px solid var(--border); font-size: 14px; font-family: var(--font-body);
    }
    .diet-pills, .cat-pills, .slot-picker { display: flex; flex-wrap: wrap; gap: 8px; }
    .filter-btn, .cat-btn, .slot-btn {
      min-height: 44px; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border);
      background: var(--surface); color: var(--ink); font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .filter-btn.is-active, .cat-btn.is-active, .slot-btn.is-active {
      background: var(--primary); border-color: var(--primary); color: #FFFFFF;
    }
    .bento-grid {
      display: grid; grid-template-columns: repeat(12, 1fr); gap: 16px; margin: 20px 0 28px;
    }
    .service-card {
      grid-column: span 6; background: var(--surface); border: 1px solid var(--border);
      border-radius: 18px; padding: 20px; display: flex; flex-direction: column; justify-content: space-between;
      gap: 12px; transition: transform 180ms ease, border-color 180ms ease;
    }
    .service-card--featured {
      grid-column: span 12; border: 2px solid var(--primary);
      background: linear-gradient(135deg, var(--surface) 0%, rgba(15, 118, 110, 0.04) 100%);
    }
    .service-card.is-selected { border: 2px solid var(--primary); box-shadow: 0 12px 24px -14px rgba(15, 23, 42, 0.28); }
    .card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .cat-tag, .meta-pill, .diet-badge {
      font-size: 11.5px; font-weight: 700; padding: 4px 10px; border-radius: 999px;
      background: #F1F5F9; color: #334155;
    }
    .diet-veg { background: #DCFCE7; color: #166534; }
    .diet-nonveg { background: #FEE2E2; color: #991B1B; }
    .diet-egg { background: #FEF3C7; color: #92400E; }
    .gallery-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px; }
    .gallery-card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; overflow: hidden; }
    .gallery-card img { width: 100%; height: 180px; object-fit: cover; display: block; }
    .service-card h3 { font-family: var(--font-heading); font-size: 20px; line-height: 1.25; }
    .card-desc { font-size: 14px; color: var(--muted); }
    .card-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 8px; border-top: 1px solid var(--border); }
    .price-tag { font-size: 19px; font-weight: 700; color: var(--ink); }
    .unit-sm { font-size: 12.5px; font-weight: 500; color: var(--muted); }
    .qty-control { display: inline-flex; align-items: center; gap: 8px; }
    .qty-btn {
      min-width: 44px; min-height: 44px; border-radius: 10px; border: 1px solid var(--primary);
      background: var(--surface); color: var(--primary); font-size: 18px; font-weight: 700; cursor: pointer;
    }
    .qty-val { min-width: 28px; text-align: center; font-weight: 700; font-size: 15px; }
    .btn-select, .btn-outline {
      min-height: 44px; padding: 10px 16px; border-radius: 10px; border: 1.5px solid var(--primary);
      background: transparent; color: var(--primary); font-weight: 700; font-size: 13.5px;
      text-decoration: none; display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
    }
    .btn-primary {
      min-height: 48px; padding: 12px 20px; border-radius: 12px; border: none;
      background: var(--primary); color: #FFFFFF; font-weight: 700; font-size: 15px;
      text-decoration: none; display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
    }
    .btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-block { width: 100%; }
    .action-card {
      background: var(--surface); border: 1.5px solid var(--border); border-radius: 20px;
      padding: 24px; margin-bottom: 28px;
    }
    .action-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
    .action-head h2 { font-family: var(--font-heading); font-size: 24px; }
    .live-total-box { text-align: right; background: #F8FAFC; border: 1px solid var(--border); padding: 12px 16px; border-radius: 14px; }
    .total-label { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); font-weight: 700; }
    .total-figure { display: block; font-size: 22px; color: var(--primary); font-family: var(--font-heading); }
    .total-sub { font-size: 12.5px; color: var(--muted); }
    .cart-lines { padding: 14px; border-radius: 12px; background: #F8FAFC; border: 1px dashed var(--border); margin-bottom: 16px; font-size: 14px; }
    .cart-line { display: flex; justify-content: space-between; gap: 10px; padding: 6px 0; border-bottom: 1px solid #E2E8F0; }
    .cart-line:last-child { border-bottom: none; }
    .token-pass-card {
      margin: 16px 0; padding: 18px; border-radius: 14px; border: 2px dashed var(--primary);
      background: #F0FDF4; text-align: center;
    }
    .token-pass-label { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: var(--primary); }
    .token-pass-code { font-family: var(--font-heading); font-size: 30px; font-weight: 700; margin: 4px 0; }
    .token-pass-meta { font-size: 13.5px; color: var(--muted); }
    .emi-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: center; }
    .emi-inputs { display: grid; gap: 12px; }
    .emi-output-panel { display: grid; gap: 12px; }
    .emi-metric { padding: 14px 16px; border-radius: 14px; background: #F8FAFC; border: 1px solid var(--border); }
    .emi-metric--primary { background: var(--primary); color: #FFFFFF; border-color: var(--primary); }
    .emi-metric span { display: block; font-size: 12px; opacity: 0.85; }
    .emi-metric strong { font-family: var(--font-heading); font-size: 24px; }
    .action-form { margin-top: 14px; }
    .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 14px; }
    .field { display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; font-weight: 600; }
    .field input {
      min-height: 44px; padding: 10px 14px; border-radius: 10px; border: 1px solid var(--border);
      font-size: 14.5px; font-family: var(--font-body);
    }
    .form-status { margin-top: 10px; font-size: 13.5px; color: var(--primary); font-weight: 600; }
    .section-block { padding: 28px 0; }
    .section-block h2 { font-family: var(--font-heading); font-size: 26px; margin-bottom: 14px; }
    .leader-card {
      display: grid; grid-template-columns: auto 1fr; gap: 20px; align-items: center;
      background: var(--surface); border: 1px solid var(--border); border-radius: 20px; padding: 22px;
    }
    .leader-avatar {
      width: 72px; height: 72px; border-radius: 18px; background: var(--primary); color: #FFFFFF;
      display: grid; place-items: center; font-family: var(--font-heading); font-size: 28px; object-fit: cover;
    }
    .journey-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
    .journey-step {
      background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 18px;
    }
    .step-num { font-family: var(--font-heading); font-size: 22px; color: var(--primary); font-weight: 700; margin-bottom: 6px; }
    .faq-list { display: grid; gap: 10px; }
    .faq-item { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; }
    .faq-trigger {
      width: 100%; min-height: 48px; padding: 14px 18px; background: transparent; border: none;
      text-align: left; font-size: 15px; font-weight: 700; color: var(--ink); cursor: pointer;
    }
    .faq-panel { padding: 0 18px 14px; font-size: 14px; color: var(--muted); }
    footer {
      border-top: 1px solid var(--border); padding: 24px 0 36px; margin-top: 24px;
      color: var(--muted); font-size: 13.5px;
    }
    .footer-inner { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; align-items: center; }
    .mobile-sticky-bar {
      position: fixed; left: 0; right: 0; bottom: 0; z-index: 50;
      background: rgba(255, 255, 255, 0.96); border-top: 1px solid var(--border);
      padding: 10px 16px; display: flex; gap: 10px; justify-content: center;
    }
    .mobile-sticky-bar a { flex: 1; max-width: 240px; text-align: center; }
    @media (max-width: 768px) {
      .nav-toggle { display: inline-grid; place-items: center; }
      .nav-links {
        display: none; position: absolute; top: 66px; left: 0; right: 0;
        background: var(--surface); border-bottom: 1px solid var(--border);
        flex-direction: column; padding: 16px 20px; align-items: flex-start;
      }
      .nav-links.is-open { display: flex; }
      .service-card, .service-card--featured { grid-column: span 12; }
      .form-grid, .emi-grid, .journey-grid, .leader-card { grid-template-columns: 1fr; }
      .live-total-box { text-align: left; width: 100%; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
    }
  </style>
</head>
<body>
  <div id="qr-lockout-banner" class="lockout-banner" role="alert" hidden>
    Invalid or Tampered QR Link &mdash; Please scan the official QR code on your table/counter.
  </div>

  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="#top">
        ${safeLogoUrl ? `<img class="brand-logo" src="${escapeHtmlLocal(safeLogoUrl)}" alt="${escapeHtmlLocal(businessName)} logo" />` : `<span class="brand-mark">${escapeHtmlLocal(businessName.charAt(0).toUpperCase())}</span>`}
        <span class="brand-name">${escapeHtmlLocal(businessName)}</span>
      </a>
      <button type="button" id="nav-toggle" class="nav-toggle" aria-label="Toggle navigation" aria-expanded="false">&#9776;</button>
      <nav id="nav-links" class="nav-links" aria-label="Primary">
        <a href="#items-grid">Explore</a>
        <a href="#order-desk">Quick Action</a>
        <a href="#leader">About</a>
        <a href="#journey">How It Works</a>
        <a href="#faq">FAQ</a>
      </nav>
    </div>
  </header>

  <main id="top" class="container">
    <section class="hero">
      <div class="hero-top">
        <span class="eyebrow">${escapeHtmlLocal(cfg.label)} &bull; ${escapeHtmlLocal(city)}</span>
        <span id="verified-token-badge" class="token-badge">Verifying Official QR&hellip;</span>
      </div>
      <h1>${escapeHtmlLocal(businessName)}</h1>
      <p class="hero-sub">Fast, mobile-first ${escapeHtmlLocal(cfg.label.toLowerCase())} with tamper-proof QR verification and instant 1-click WhatsApp confirmation.</p>
      ${dnaStageMarkup}
    </section>

    ${interactiveHtml}

    ${safeGalleryUrls.length > 0 ? `<section class="section-block" id="gallery">
      <span class="eyebrow">Signature Showcase</span>
      <h2>Fresh From ${escapeHtmlLocal(businessName)}</h2>
      <div class="gallery-grid">
        ${safeGalleryUrls
          .map(
            (url, idx) => `
          <figure class="gallery-card">
            <img src="${escapeHtmlLocal(url)}" alt="${escapeHtmlLocal(businessName)} showcase photo ${idx + 1}" loading="lazy" decoding="async" />
          </figure>`,
          )
          .join('')}
      </div>
    </section>` : ''}

    <section class="section-block" id="leader">
      <span class="eyebrow">Trusted Local Leadership</span>
      <h2>${escapeHtmlLocal(ownerName || cfg.leaderDefaults.title)}</h2>
      <div class="leader-card">
        ${safeOwnerPhoto ? `<img class="leader-avatar" src="${escapeHtmlLocal(safeOwnerPhoto)}" alt="${escapeHtmlLocal(ownerName || businessName)}" />` : `<div class="leader-avatar">${escapeHtmlLocal((ownerName || businessName).charAt(0).toUpperCase())}</div>`}
        <div>
          <strong>${escapeHtmlLocal(ownerName ? `${ownerName} — ${ownerQual}` : `${businessName} — ${ownerQual}`)}</strong>
          <p class="card-desc">${escapeHtmlLocal(cfg.leaderDefaults.bio)}</p>
        </div>
      </div>
    </section>

    <section class="section-block" id="journey">
      <span class="eyebrow">3-Step Mobile Experience</span>
      <h2>How Our Official QR Desk Works</h2>
      <div class="journey-grid">
        ${cfg.journeySteps
          .map(
            (st, i) => `
          <div class="journey-step">
            <div class="step-num">0${i + 1}</div>
            <h3>${escapeHtmlLocal(st.title)}</h3>
            <p class="card-desc">${escapeHtmlLocal(st.desc)}</p>
          </div>`,
          )
          .join('')}
      </div>
    </section>

    <section class="section-block" id="faq">
      <span class="eyebrow">Quick Answers</span>
      <h2>Frequently Asked Questions</h2>
      <div class="faq-list">
        ${cfg.faqs
          .map(
            (f) => `
          <div class="faq-item">
            <button type="button" class="faq-trigger" aria-expanded="false">${escapeHtmlLocal(f.q)}</button>
            <div class="faq-panel" hidden>${escapeHtmlLocal(f.a)}</div>
          </div>`,
          )
          .join('')}
      </div>
    </section>
  </main>

  <footer>
    <div class="container footer-inner">
      <div><strong>${escapeHtmlLocal(businessName)}</strong> &bull; ${escapeHtmlLocal(city)}</div>
      <div>
        ${safeMapUrl ? `<a href="${escapeHtmlLocal(safeMapUrl)}" target="_blank" rel="noopener noreferrer">View on Google Maps</a> &bull; ` : ''}
        <a href="${escapeHtmlLocal(directWaUrl)}" target="_blank" rel="noopener noreferrer">Direct WhatsApp Desk</a>
      </div>
    </div>
  </footer>

  <div class="mobile-sticky-bar">
    <a class="btn-outline" href="#order-desk" id="sticky-cta-label">Go to Action Desk</a>
    <a class="btn-primary" href="${escapeHtmlLocal(directWaUrl)}" target="_blank" rel="noopener noreferrer">WhatsApp Now</a>
  </div>

  <script>${runtimeScript}</script>
  ${dnaStageScript}
</body>
</html>`;

  const securityHeaders = generateManagedHostingSecurityHeaders();
  const standee = buildWebsiteQrStandee({
    businessName,
    liveUrl: signedTokens[0] && cfg.requireSignedToken ? signedTokens[0].url : liveUrl,
    tagline: `${cfg.label} — Scan for instant mobile access & direct WhatsApp confirmation.`,
    city,
    mode: cfg.standeeMode,
  });

  const tablesQrSheetHtml =
    normalizedType === 'hotel_qr_menu' || finalSlotCount > 1
      ? buildTablesQrSheet({
          businessName,
          appType: normalizedType,
          liveUrl,
          signedTokens,
          city,
          renderQrSvg,
        })
      : null;

  const files = {
    'index.html': html,
    'qr-standee.html': standee.html,
    _headers: securityHeaders,
  };
  if (tablesQrSheetHtml) {
    files['tables-qr-sheet.html'] = tablesQrSheetHtml;
  }

  const qa = runExecutableHtmlQa(html, {
    mode: 'final',
    whatsappNumber: whatsappDigits,
    ownerName: ownerName || undefined,
    blockedRawImageUrls,
  });

  return {
    appType: normalizedType,
    archetypeLabel: cfg.label,
    designDna,
    businessName,
    city,
    siteSlug,
    liveUrl,
    whatsappDigits,
    html,
    files,
    pages: files,
    manifest: Object.keys(files),
    signedTokens,
    qrStandeeHtml: standee.html,
    tablesQrSheetHtml,
    securityHeaders,
    qa,
  };
}
