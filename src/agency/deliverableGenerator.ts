/**
 * CorpOS v4.3.2 Client Deliverable Website Generator & Client-Grade HTML Email Builder
 * (`src/agency/deliverableGenerator.ts`).
 *
 * - Zero external dependencies; browser-safe (Node `fs`/`path` loaded lazily only under Node.js).
 * - HTML-escapes every dynamic/client field to prevent XSS / HTML injection.
 * - Uses structured `ClientBrief` (real E.164 WhatsApp number, services, timings, address,
 *   brand colors, special requests) + `revisionNotes` so raw email replies ("Yes, I am interested!")
 *   NEVER leak into the built website.
 * - Supports versioned preview/final filenames (`v2`, `v3`) on revisions while preserving
 *   `<Client>-Preview.html` / `<Client>-Final.html` for initial `v1` builds (`revisionCount === 0`).
 * - Formats clean, human, mobile-readable HTML emails for `work_approve` (including
 *   "WHAT WE UPDATED FOR YOU (vN)" on revisions) and `pay_confirm`.
 */

import type {
  AgencyDeal,
  ClientBrief,
  DeliverableArtifactSet,
  InvoiceRecord,
  RevisionNote,
} from '../core/types.ts';

export function escapeHtml(input: string): string {
  return String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatInrAmount(amountInr: number): string {
  const num = Number.isFinite(amountInr) ? Math.max(0, Math.round(amountInr)) : 0;
  try {
    return new Intl.NumberFormat('en-IN').format(num);
  } catch {
    return String(num);
  }
}

export function sanitizeDealFileToken(dealId: string): string {
  const cleaned = String(dealId || 'deal')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return cleaned || 'deal';
}

export function slugifyClientAttachmentBase(clientName: string): string {
  const words = String(clientName || 'Client-Website')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.length > 0 ? words.join('-') : 'Client-Website';
}

export function getDeliverableAttachmentFilenames(
  clientName: string,
  revisionCount = 0,
): {
  previewFilename: string;
  finalFilename: string;
} {
  const base = slugifyClientAttachmentBase(clientName);
  const rev = Math.max(0, Math.round(Number(revisionCount || 0)));
  if (rev > 0) {
    const versionTag = `v${rev + 1}`;
    return {
      previewFilename: `${base}-Preview-${versionTag}.html`,
      finalFilename: `${base}-Final-${versionTag}.html`,
    };
  }
  return {
    previewFilename: `${base}-Preview.html`,
    finalFilename: `${base}-Final.html`,
  };
}

function buildSafeWhatsAppHref(
  clientName: string,
  niche: string,
  phone?: string | null,
): string {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  const message = encodeURIComponent(
    `Hi ${clientName} team, I would like to book an appointment / inquiry regarding ${niche}.`,
  );
  if (digits.length >= 10 && digits.length <= 15) {
    const normalized =
      digits.length === 10 && /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : digits;
    return `https://wa.me/${normalized}?text=${message}`;
  }
  return `https://wa.me/?text=${message}`;
}

function resolveBrandPalette(brandColors?: string | null): {
  accent: string;
  accentDark: string;
  heroBg: string;
  ink: string;
} {
  const raw = String(brandColors || '').trim();
  const hexMatch = raw.match(/#([0-9a-fA-F]{6})\b/);
  if (hexMatch) {
    const hex = `#${hexMatch[1]}`;
    return {
      accent: hex,
      accentDark: hex,
      heroBg: 'linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%)',
      ink: '#0f172a',
    };
  }
  const lower = raw.toLowerCase();
  if (/navy/.test(lower)) {
    return {
      accent: '#1e3a8a',
      accentDark: '#172554',
      heroBg: 'linear-gradient(180deg, #eff6ff 0%, #f8fafc 100%)',
      ink: '#0f172a',
    };
  }
  if (/royal\s*blue|\bblue\b/.test(lower)) {
    return {
      accent: '#1d4ed8',
      accentDark: '#1e40af',
      heroBg: 'linear-gradient(180deg, #eff6ff 0%, #f8fafc 100%)',
      ink: '#0f172a',
    };
  }
  if (/emerald|forest|green/.test(lower)) {
    return {
      accent: '#047857',
      accentDark: '#065f46',
      heroBg: 'linear-gradient(180deg, #ecfdf5 0%, #f8fafc 100%)',
      ink: '#0f172a',
    };
  }
  if (/gold|warm|amber/.test(lower)) {
    return {
      accent: '#b45309',
      accentDark: '#92400e',
      heroBg: 'linear-gradient(180deg, #fffbeb 0%, #f8fafc 100%)',
      ink: '#0f172a',
    };
  }
  if (/purple|indigo/.test(lower)) {
    return {
      accent: '#6d28d9',
      accentDark: '#5b21b6',
      heroBg: 'linear-gradient(180deg, #f5f3ff 0%, #f8fafc 100%)',
      ink: '#0f172a',
    };
  }
  if (/burgundy|crimson|maroon|\bred\b/.test(lower)) {
    return {
      accent: '#991b1b',
      accentDark: '#7f1d1d',
      heroBg: 'linear-gradient(180deg, #fef2f2 0%, #f8fafc 100%)',
      ink: '#0f172a',
    };
  }
  return {
    accent: '#0f766e',
    accentDark: '#115e59',
    heroBg: 'linear-gradient(180deg, #ffffff 0%, #f1f5f9 100%)',
    ink: '#0f172a',
  };
}

function looksLikeRawEmailReply(text: string): boolean {
  const s = String(text || '').trim();
  if (!s) return true;
  return (
    /^(?:yes|yeah|yep|sure|hi|hello|dear|ok|okay|thanks|thank\s+you)\b/i.test(s) ||
    /\b(?:i'?m\s+interested|we'?re\s+interested|please\s+build|go\s+ahead|let'?s\s+do\s+it|sounds\s+good|send\s+(?:the\s+)?proposal)\b/i.test(
      s,
    )
  );
}

function buildCleanHeroLead(
  clientName: string,
  niche: string,
  requirementsText: string,
  clientBrief?: ClientBrief | null,
): string {
  if (clientBrief && clientBrief.services.length > 0) {
    const svcList = clientBrief.services.slice(0, 4).join(', ');
    const timingClause = clientBrief.business_timings
      ? ` Open ${clientBrief.business_timings}.`
      : '';
    return `Trusted ${niche} care and services at ${clientName}, featuring ${svcList} with instant WhatsApp appointment booking.${timingClause}`;
  }
  const raw = String(requirementsText || '').trim();
  if (raw && !looksLikeRawEmailReply(raw)) {
    return raw.slice(0, 260);
  }
  return `Fast, mobile-friendly experience for ${clientName} (${niche}) with clear service highlights and effortless 1-tap WhatsApp appointment booking.`;
}

function deriveNicheHighlights(
  niche: string,
  clientBrief?: ClientBrief | null,
): Array<{ title: string; desc: string }> {
  if (clientBrief && clientBrief.services.length > 0) {
    return clientBrief.services.slice(0, 6).map((service) => ({
      title: service,
      desc: `Dedicated ${service.toLowerCase()} delivered by the ${clientBrief.business_name || 'clinic'} team with transparent guidance and easy WhatsApp scheduling.`,
    }));
  }
  const lower = String(niche || '').toLowerCase();
  if (/dental|clinic|doctor|health|ortho|physio|medical/.test(lower)) {
    return [
      {
        title: 'Instant WhatsApp Appointment Booking',
        desc: 'Patients pick a preferred slot and connect with your front desk in one tap on mobile.',
      },
      {
        title: 'Clear Treatments & Specialist Overview',
        desc: 'Organized care services, doctor credentials, and clinic timings designed for quick trust.',
      },
      {
        title: 'Fast Mobile Experience & Maps Directions',
        desc: 'Loads instantly on 4G mobile networks with clear location guidance and zero clutter.',
      },
    ];
  }
  if (/gym|fitness|yoga|studio|trainer/.test(lower)) {
    return [
      {
        title: '1-Tap Trial & Membership Inquiries',
        desc: 'Capture motivated local visitors directly on WhatsApp without slow forms.',
      },
      {
        title: 'Programs, Batch Timings & Pricing Clarity',
        desc: 'Showcase personal training, group classes, and transformation highlights cleanly.',
      },
      {
        title: 'Mobile-First Speed & Local Discovery',
        desc: 'Engineered to look crisp on every phone screen and convert Google Maps visitors.',
      },
    ];
  }
  if (/cafe|restaurant|bakery|food|hotel|salon|spa/.test(lower)) {
    return [
      {
        title: 'Quick Table & Order Booking via WhatsApp',
        desc: 'Let guests reserve a spot or place inquiries straight from their phone in seconds.',
      },
      {
        title: 'Signature Menu & Experience Highlights',
        desc: 'Present your best offerings, seasonal specials, and opening hours cleanly.',
      },
      {
        title: 'Built for Local Mobile Visitors',
        desc: 'Lightweight, fast-loading layout designed for customers searching nearby.',
      },
    ];
  }
  return [
    {
      title: 'Direct WhatsApp Inquiry & Booking CTA',
      desc: 'Visitors reach your team in one tap from mobile without friction or lost leads.',
    },
    {
      title: 'Clear Services & Value Proposition',
      desc: 'Structured layout highlighting your expertise, process, and client outcomes.',
    },
    {
      title: 'Fast, Self-Contained & Mobile-Ready',
      desc: 'Clean responsive HTML that loads rapidly and runs with zero monthly SaaS overhead.',
    },
  ];
}

export type DeliverableDealInput = Pick<
  AgencyDeal,
  'dealId' | 'clientName' | 'contactName' | 'contactEmail' | 'niche' | 'requirementsText'
> & {
  clientBrief?: ClientBrief | null;
  revisionCount?: number;
  revisionNotes?: RevisionNote[];
};

/**
 * Generates a real, self-contained, responsive HTML5 website tailored to the client's
 * structured `ClientBrief`, brand palette, services, timings, address, and WhatsApp booking CTA.
 */
export function generateClientWebsiteHtml(input: {
  deal: DeliverableDealInput;
  variant: 'preview' | 'final';
  whatsappPhone?: string | null;
  studioName?: string;
}): string {
  const brief = input.deal.clientBrief ?? null;
  const revCount = Math.max(0, Math.round(Number(input.deal.revisionCount || 0)));
  const versionLabel = revCount > 0 ? `v${revCount + 1}` : 'v1';

  const rawClientName = brief?.business_name || input.deal.clientName || 'Your Business';
  const clientName = escapeHtml(rawClientName);
  const niche = escapeHtml(input.deal.niche || 'Local Business Services');
  const leadCopy = escapeHtml(
    buildCleanHeroLead(
      rawClientName,
      input.deal.niche || 'Local Business Services',
      input.deal.requirementsText,
      brief,
    ),
  );
  const effectivePhone = brief?.whatsapp_number || brief?.phone_number || input.whatsappPhone || null;
  const waHref = escapeHtml(
    buildSafeWhatsAppHref(rawClientName, input.deal.niche, effectivePhone),
  );
  const contactEmail = escapeHtml(input.deal.contactEmail || '');
  const highlights = deriveNicheHighlights(input.deal.niche, brief);
  const palette = resolveBrandPalette(brief?.brand_colors);
  const year = new Date().getFullYear();

  const previewBanner =
    input.variant === 'preview'
      ? `<div class="preview-banner" role="banner">PREVIEW (${versionLabel}) &mdash; Draft prepared for ${clientName}. Final clean production version will be sent upon confirmation.</div>`
      : '';

  const featureCardsHtml = highlights
    .map(
      (item, idx) => `
      <article class="card">
        <div class="card-num">0${idx + 1}</div>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.desc)}</p>
      </article>`,
    )
    .join('\n');

  const hasVisitDetails = Boolean(
    brief?.business_timings || brief?.address || brief?.google_maps_url || effectivePhone,
  );
  const visitSectionHtml = hasVisitDetails
    ? `
    <section class="section section-alt" id="visit">
      <div class="container">
        <h2 class="section-title">Visit &amp; Contact ${clientName}</h2>
        <div class="grid">
          ${
            brief?.business_timings
              ? `<article class="card"><div class="card-num">HOURS</div><h3>Working Timings</h3><p>${escapeHtml(brief.business_timings)}</p></article>`
              : ''
          }
          ${
            brief?.address
              ? `<article class="card"><div class="card-num">LOCATION</div><h3>Address</h3><p>${escapeHtml(brief.address)}</p>${
                  brief.google_maps_url
                    ? `<p style="margin-top:10px;"><a class="inline-link" href="${escapeHtml(brief.google_maps_url)}" target="_blank" rel="noopener noreferrer">Open in Google Maps &rarr;</a></p>`
                    : ''
                }</article>`
              : ''
          }
          ${
            effectivePhone
              ? `<article class="card"><div class="card-num">WHATSAPP</div><h3>Direct Booking Desk</h3><p>+${escapeHtml(effectivePhone.replace(/[^\d]/g, ''))}</p><p style="margin-top:10px;"><a class="inline-link" href="${waHref}" target="_blank" rel="noopener noreferrer">Message on WhatsApp &rarr;</a></p></article>`
              : ''
          }
        </div>
      </div>
    </section>`
    : '';

  const wantsPricing = Boolean(
    brief?.special_requests?.some((r) => /pricing/i.test(r)),
  );
  const pricingSectionHtml = wantsPricing
    ? `
    <section class="section" id="pricing">
      <div class="container">
        <h2 class="section-title">Transparent Consultation &amp; Care Plans</h2>
        <p class="section-sub">Clear, upfront guidance before every visit—message us on WhatsApp for exact package availability.</p>
        <div class="grid">
          <article class="card">
            <div class="card-num">STARTER</div>
            <h3>Consultation &amp; Assessment</h3>
            <p>Full initial checkup, clear treatment roadmap, and zero hidden surprises.</p>
          </article>
          <article class="card">
            <div class="card-num">POPULAR</div>
            <h3>Complete Care Package</h3>
            <p>Priority appointment slots, follow-up support, and tailored care plan via WhatsApp.</p>
          </article>
        </div>
      </div>
    </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${clientName} | ${niche}${input.variant === 'preview' ? ` (Preview ${versionLabel})` : ''}</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --ink: ${palette.ink};
      --muted: #475569;
      --accent: ${palette.accent};
      --accent-dark: ${palette.accentDark};
      --wa: #16a34a;
      --wa-dark: #15803d;
      --border: #e2e8f0;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    .preview-banner {
      background: #fef3c7;
      color: #92400e;
      border-bottom: 1px solid #fcd34d;
      text-align: center;
      font-size: 13px;
      font-weight: 600;
      padding: 10px 16px;
      letter-spacing: 0.02em;
    }
    .container { max-width: 1040px; margin: 0 auto; padding: 0 20px; }
    header {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
      z-index: 10;
    }
    .nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 0;
    }
    .brand {
      font-size: 20px;
      font-weight: 700;
      color: var(--ink);
      text-decoration: none;
      letter-spacing: -0.02em;
    }
    .brand span { color: var(--accent); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 12px 22px;
      border-radius: 10px;
      font-weight: 600;
      font-size: 15px;
      text-decoration: none;
      transition: background 0.15s ease, transform 0.15s ease;
    }
    .btn-wa { background: var(--wa); color: #ffffff; }
    .btn-wa:hover { background: var(--wa-dark); }
    .btn-outline {
      background: var(--surface);
      color: var(--ink);
      border: 1px solid var(--border);
    }
    .btn-outline:hover { background: #f1f5f9; }
    .inline-link { color: var(--accent); font-weight: 600; text-decoration: none; }
    .inline-link:hover { text-decoration: underline; }
    .hero {
      padding: 64px 0 56px;
      background: ${palette.heroBg};
      border-bottom: 1px solid var(--border);
    }
    .eyebrow {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--accent);
      margin-bottom: 14px;
    }
    h1 {
      font-size: clamp(30px, 5vw, 48px);
      line-height: 1.15;
      letter-spacing: -0.03em;
      max-width: 740px;
      margin-bottom: 18px;
    }
    .lead {
      font-size: 17px;
      color: var(--muted);
      max-width: 640px;
      margin-bottom: 28px;
    }
    .cta-row { display: flex; flex-wrap: wrap; gap: 12px; }
    .section { padding: 56px 0; }
    .section-alt { background: #ffffff; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
    .section-title {
      font-size: 26px;
      letter-spacing: -0.02em;
      margin-bottom: 10px;
    }
    .section-sub {
      color: var(--muted);
      margin-bottom: 28px;
      max-width: 640px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 20px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px;
    }
    .card-num {
      font-size: 12px;
      font-weight: 700;
      color: var(--accent);
      margin-bottom: 8px;
      letter-spacing: 0.04em;
    }
    .card h3 { font-size: 18px; margin-bottom: 8px; }
    .card p { color: var(--muted); font-size: 15px; }
    .booking-box {
      background: var(--accent-dark);
      color: #ffffff;
      border-radius: 18px;
      padding: 36px 28px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
    }
    .booking-box h2 { font-size: 24px; margin-bottom: 8px; }
    .booking-box p { color: #e2e8f0; max-width: 560px; font-size: 15px; }
    footer {
      border-top: 1px solid var(--border);
      padding: 28px 0 40px;
      color: var(--muted);
      font-size: 14px;
    }
    .footer-inner {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 12px;
    }
    @media (max-width: 640px) {
      .hero { padding: 44px 0 40px; }
      .nav { flex-wrap: wrap; }
      .booking-box { padding: 28px 20px; }
    }
  </style>
</head>
<body>
  ${previewBanner}
  <header>
    <div class="container nav">
      <a class="brand" href="#top">${clientName}<span>.</span></a>
      <a class="btn btn-wa" href="${waHref}" target="_blank" rel="noopener noreferrer">Book on WhatsApp</a>
    </div>
  </header>

  <main id="top">
    <section class="hero">
      <div class="container">
        <div class="eyebrow">${niche}</div>
        <h1>Modern, effortless booking &amp; care at ${clientName}</h1>
        <p class="lead">${leadCopy}</p>
        <div class="cta-row">
          <a class="btn btn-wa" href="${waHref}" target="_blank" rel="noopener noreferrer">Book Appointment on WhatsApp</a>
          <a class="btn btn-outline" href="#services">Explore Services</a>
        </div>
      </div>
    </section>

    <section class="section" id="services">
      <div class="container">
        <h2 class="section-title">${brief && brief.services.length > 0 ? 'Our Key Services' : 'Designed for Your Customers'}</h2>
        <p class="section-sub">Fast, trustworthy, and mobile-first so visitors can understand your services and connect with ${clientName} immediately.</p>
        <div class="grid">
${featureCardsHtml}
        </div>
      </div>
    </section>
${pricingSectionHtml}
${visitSectionHtml}
    <section class="section" id="book">
      <div class="container">
        <div class="booking-box">
          <div>
            <h2>Ready to connect with ${clientName}?</h2>
            <p>Message us directly on WhatsApp for quick availability, pricing questions, or instant appointment scheduling.</p>
          </div>
          <a class="btn btn-wa" href="${waHref}" target="_blank" rel="noopener noreferrer">Chat on WhatsApp Now</a>
        </div>
      </div>
    </section>
  </main>

  <footer>
    <div class="container footer-inner">
      <div>&copy; ${year} ${clientName}. All rights reserved.</div>
      <div>${contactEmail ? `Contact: ${contactEmail}` : niche}</div>
    </div>
  </footer>
</body>
</html>
`;
}

function isNodeRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    Boolean(process.versions && process.versions.node)
  );
}

/**
 * Writes HTML deliverables to disk in Node.js environments with strict path-jail validation.
 * For `revisionCount > 0`, writes versioned files (`<deal>-preview-v2.html`, `<deal>-final-v2.html`)
 * AND keeps canonical `<deal>-preview.html` / `<deal>-final.html` synced.
 */
export async function generateAndPersistDeliverableWebsites(
  deal: DeliverableDealInput,
  options?: {
    outputDir?: string;
    whatsappPhone?: string | null;
  },
): Promise<{
  previewHtml: string;
  finalHtml: string;
  artifacts: DeliverableArtifactSet;
}> {
  const revCount = Math.max(0, Math.round(Number(deal.revisionCount || 0)));
  const previewHtml = generateClientWebsiteHtml({
    deal,
    variant: 'preview',
    whatsappPhone: options?.whatsappPhone ?? deal.clientBrief?.whatsapp_number ?? null,
  });
  const finalHtml = generateClientWebsiteHtml({
    deal,
    variant: 'final',
    whatsappPhone: options?.whatsappPhone ?? deal.clientBrief?.whatsapp_number ?? null,
  });
  const { previewFilename, finalFilename } = getDeliverableAttachmentFilenames(
    deal.clientName,
    revCount,
  );

  if (!isNodeRuntime()) {
    return {
      previewHtml,
      finalHtml,
      artifacts: {
        previewPath: null,
        finalPath: null,
        previewFilename,
        finalFilename,
        writtenToDisk: false,
      },
    };
  }

  try {
    const fsSpec = 'node:fs';
    const pathSpec = 'node:path';
    const fs = (await import(/* @vite-ignore */ fsSpec)) as typeof import('node:fs');
    const path = (await import(/* @vite-ignore */ pathSpec)) as typeof import('node:path');

    const baseDir = path.resolve(
      options?.outputDir || path.join(process.cwd(), 'artifacts', 'deliverables'),
    );
    fs.mkdirSync(baseDir, { recursive: true });

    const safeToken = sanitizeDealFileToken(deal.dealId);
    const versionSuffix = revCount > 0 ? `-v${revCount + 1}` : '';
    const previewPath = path.resolve(baseDir, `${safeToken}-preview${versionSuffix}.html`);
    const finalPath = path.resolve(baseDir, `${safeToken}-final${versionSuffix}.html`);
    const latestPreviewPath = path.resolve(baseDir, `${safeToken}-preview.html`);
    const latestFinalPath = path.resolve(baseDir, `${safeToken}-final.html`);

    const prefix = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
    if (
      !previewPath.startsWith(prefix) ||
      !finalPath.startsWith(prefix) ||
      !latestPreviewPath.startsWith(prefix) ||
      !latestFinalPath.startsWith(prefix)
    ) {
      throw new Error(`Deliverable path escaped output jail for deal ${deal.dealId}`);
    }

    fs.writeFileSync(previewPath, previewHtml, 'utf8');
    fs.writeFileSync(finalPath, finalHtml, 'utf8');
    if (versionSuffix) {
      fs.writeFileSync(latestPreviewPath, previewHtml, 'utf8');
      fs.writeFileSync(latestFinalPath, finalHtml, 'utf8');
    }

    return {
      previewHtml,
      finalHtml,
      artifacts: {
        previewPath,
        finalPath,
        previewFilename,
        finalFilename,
        writtenToDisk: true,
      },
    };
  } catch {
    return {
      previewHtml,
      finalHtml,
      artifacts: {
        previewPath: null,
        finalPath: null,
        previewFilename,
        finalFilename,
        writtenToDisk: false,
      },
    };
  }
}

/**
 * Reads a persisted HTML deliverable (`preview` or `final`) from `artifacts/deliverables/`
 * when available in Node.js, or falls back deterministically to generating it in memory.
 */
export async function loadOrGenerateDeliverableHtml(
  deal: DeliverableDealInput,
  variant: 'preview' | 'final',
  options?: {
    outputDir?: string;
    whatsappPhone?: string | null;
  },
): Promise<{ filename: string; content: string; diskPath: string | null }> {
  const revCount = Math.max(0, Math.round(Number(deal.revisionCount || 0)));
  const { previewFilename, finalFilename } = getDeliverableAttachmentFilenames(
    deal.clientName,
    revCount,
  );
  const filename = variant === 'preview' ? previewFilename : finalFilename;

  if (isNodeRuntime()) {
    try {
      const fsSpec = 'node:fs';
      const pathSpec = 'node:path';
      const fs = (await import(/* @vite-ignore */ fsSpec)) as typeof import('node:fs');
      const path = (await import(/* @vite-ignore */ pathSpec)) as typeof import('node:path');

      const baseDir = path.resolve(
        options?.outputDir || path.join(process.cwd(), 'artifacts', 'deliverables'),
      );
      const safeToken = sanitizeDealFileToken(deal.dealId);
      const versionSuffix = revCount > 0 ? `-v${revCount + 1}` : '';
      const versionedPath = path.resolve(baseDir, `${safeToken}-${variant}${versionSuffix}.html`);
      const canonicalPath = path.resolve(baseDir, `${safeToken}-${variant}.html`);
      const prefix = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;

      for (const candidatePath of [versionedPath, canonicalPath]) {
        if (candidatePath.startsWith(prefix) && fs.existsSync(candidatePath)) {
          const diskContent = fs.readFileSync(candidatePath, 'utf8');
          if (diskContent.trim().length > 0) {
            return { filename, content: diskContent, diskPath: candidatePath };
          }
        }
      }
    } catch {
      // Fallback to deterministic generation below
    }
  }

  return {
    filename,
    content: generateClientWebsiteHtml({
      deal,
      variant,
      whatsappPhone: options?.whatsappPhone ?? deal.clientBrief?.whatsapp_number ?? null,
    }),
    diskPath: null,
  };
}

/**
 * Converts clean plain-text outreach/follow-up copy into mobile-readable UTF-8 HTML.
 */
export function renderPlainCopyAsClientHtml(text: string): string {
  const paragraphs = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;line-height:1.6;">${escapeHtml(p).replace(/\n/g, '<br />')}</p>`,
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background:#ffffff;color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    ${paragraphs}
  </div>
</body>
</html>`;
}

/**
 * Clean, human, mobile-readable HTML + plain-text email for `work_approve` (Preview & Invoice).
 * When `revisionCount > 0`, prominently summarizes "WHAT WE UPDATED FOR YOU (vN)" so the
 * client immediately sees every requested edit reflected.
 */
export function buildWorkPreviewClientEmail(input: {
  firstName: string;
  clientName: string;
  niche: string;
  scopeSummary: string;
  invoice: Pick<InvoiceRecord, 'invoiceId' | 'amountInr' | 'dueDate'>;
  previewFilename: string;
  upiId: string;
  payeeName: string;
  paymentLink: string | null;
  revisionCount?: number;
  revisionChanges?: string[];
}): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const formattedInr = formatInrAmount(input.invoice.amountInr);
  const safeFirst = escapeHtml(input.firstName || 'there');
  const safeClient = escapeHtml(input.clientName);
  const safeScope = escapeHtml(input.scopeSummary || input.niche);
  const safeInvoiceId = escapeHtml(input.invoice.invoiceId);
  const safeDue = escapeHtml(input.invoice.dueDate);
  const safePreviewFile = escapeHtml(input.previewFilename);
  const safePayee = escapeHtml(input.payeeName);
  const safeUpiId = escapeHtml(input.upiId);
  const safePaymentLink = input.paymentLink ? escapeHtml(input.paymentLink) : '';
  const hasUpi = Boolean(input.upiId && input.paymentLink);

  const revCount = Math.max(0, Math.round(Number(input.revisionCount || 0)));
  const versionTag = `v${revCount + 1}`;
  const isRevision = revCount > 0;
  const changes = (input.revisionChanges || []).filter((c) => String(c).trim().length > 0);

  // Clean ASCII '-' in Subject prevents any encoding artifacts in email clients
  const subject = isRevision
    ? `Updated Website Preview (${versionTag}) & Invoice ${input.invoice.invoiceId} - ${input.clientName}`
    : `Website Preview & Invoice ${input.invoice.invoiceId} - ${input.clientName}`;

  const revisionTextBlock = isRevision
    ? [
        '',
        `WHAT WE UPDATED FOR YOU (${versionTag}):`,
        ...(changes.length > 0
          ? changes.map((c) => `- ${c}`)
          : [`- Refined design, layout, and content based on your feedback`]),
      ]
    : [];

  const textBody = [
    `Hi ${input.firstName || 'there'},`,
    '',
    isRevision
      ? `Your updated website preview (${versionTag}) for ${input.clientName} is ready! I have attached ${input.previewFilename} directly to this email so you can review the updates right in your browser.`
      : `Your website preview for ${input.clientName} is ready! I have attached ${input.previewFilename} directly to this email so you can open and view it right in your browser on phone or desktop.`,
    ...revisionTextBlock,
    '',
    `Project Scope: ${input.scopeSummary || input.niche}`,
    '',
    `Payment Details:`,
    `Amount: ₹${formattedInr} INR`,
    `Payee Name: ${input.payeeName}`,
    hasUpi ? `UPI ID: ${input.upiId}` : 'UPI / Bank Details: Reply to this email for transfer instructions.',
    `Invoice Reference: ${input.invoice.invoiceId} (Due: ${input.invoice.dueDate})`,
    hasUpi ? `Pay via UPI: ${input.paymentLink}` : '',
    '',
    `Once payment is confirmed, I will send over the clean production-ready website files right away.`,
    '',
    `Best regards,`,
    input.payeeName,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const revisionHtmlBlock = isRevision
    ? `<div style="background:#eff6ff;border-left:3px solid #1d4ed8;border-radius:6px;padding:14px 16px;margin:0 0 18px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#1d4ed8;margin-bottom:6px;">WHAT WE UPDATED FOR YOU (${escapeHtml(versionTag)})</div>
        <ul style="margin:0;padding:0 0 0 18px;font-size:14px;color:#1e293b;">
          ${(changes.length > 0
            ? changes
            : ['Refined design, layout, and content based on your feedback']
          )
            .map((c) => `<li style="margin:0 0 4px 0;">${escapeHtml(c)}</li>`)
            .join('')}
        </ul>
      </div>`
    : '';

  const paymentRowsHtml = `
    <tr>
      <td style="padding:6px 0;color:#64748b;font-size:14px;">Amount</td>
      <td style="padding:6px 0;color:#0f172a;font-size:15px;font-weight:700;text-align:right;">&#8377;${formattedInr} INR</td>
    </tr>
    <tr>
      <td style="padding:6px 0;color:#64748b;font-size:14px;">Payee Name</td>
      <td style="padding:6px 0;color:#0f172a;font-size:14px;font-weight:600;text-align:right;">${safePayee}</td>
    </tr>
    ${
      hasUpi
        ? `<tr>
      <td style="padding:6px 0;color:#64748b;font-size:14px;">UPI ID</td>
      <td style="padding:6px 0;color:#0f172a;font-size:14px;font-weight:600;text-align:right;font-family:monospace;">${safeUpiId}</td>
    </tr>`
        : ''
    }
    <tr>
      <td style="padding:6px 0;color:#64748b;font-size:14px;">Invoice Reference</td>
      <td style="padding:6px 0;color:#0f172a;font-size:14px;text-align:right;">${safeInvoiceId} (Due ${safeDue})</td>
    </tr>`;

  const upiCtaHtml = hasUpi
    ? `<div style="margin-top:16px;text-align:center;">
        <a href="${safePaymentLink}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:8px;">Pay via UPI</a>
      </div>`
    : `<p style="margin:12px 0 0 0;font-size:13px;color:#475569;">Reply to this email and I will share direct UPI or bank transfer details.</p>`;

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background:#f8fafc;color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px 24px;">
      <p style="margin:0 0 16px 0;">Hi ${safeFirst},</p>
      <p style="margin:0 0 16px 0;">${
        isRevision
          ? `Your updated website preview (<strong>${escapeHtml(versionTag)}</strong>) for <strong>${safeClient}</strong> is ready! I have attached <strong>${safePreviewFile}</strong> directly to this email so you can review all the changes right in your browser.`
          : `Your website preview for <strong>${safeClient}</strong> is ready! I have attached <strong>${safePreviewFile}</strong> directly to this email so you can open and view it right in your browser on mobile or desktop.`
      }</p>

      ${revisionHtmlBlock}

      <div style="background:#f8fafc;border-left:3px solid #0f766e;border-radius:6px;padding:12px 16px;margin:0 0 20px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#0f766e;margin-bottom:4px;">Project Scope</div>
        <div style="font-size:14px;color:#334155;">${safeScope}</div>
      </div>

      <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:18px 20px;margin:0 0 20px 0;">
        <div style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#115e59;margin-bottom:10px;">Payment Details</div>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
          ${paymentRowsHtml}
        </table>
        ${upiCtaHtml}
      </div>

      <p style="margin:0 0 20px 0;">Once payment is confirmed, I will send over your clean production-ready website files right away. Feel free to reply if you would like any quick text or layout adjustments.</p>

      <p style="margin:0;">Best regards,<br /><strong>${safePayee}</strong></p>
    </div>
  </div>
</body>
</html>`;

  return { subject, textBody, htmlBody };
}

/**
 * Clean, human, mobile-readable HTML + plain-text email for `pay_confirm` (Final Delivery).
 * Contains ZERO internal developer jargon.
 */
export function buildFinalDeliveryClientEmail(input: {
  firstName: string;
  clientName: string;
  niche: string;
  scopeSummary: string;
  invoiceRef: string;
  amountInr: number;
  finalFilename: string;
  payeeName: string;
}): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const formattedInr = formatInrAmount(input.amountInr);
  const safeFirst = escapeHtml(input.firstName || 'there');
  const safeClient = escapeHtml(input.clientName);
  const safeScope = escapeHtml(input.scopeSummary || input.niche);
  const safeInvoiceRef = escapeHtml(input.invoiceRef);
  const safeFinalFile = escapeHtml(input.finalFilename);
  const safePayee = escapeHtml(input.payeeName);

  const subject = `Final Website Delivery - ${input.clientName}`;

  const textBody = [
    `Hi ${input.firstName || 'there'},`,
    '',
    `Thank you! Payment for Invoice ${input.invoiceRef} (₹${formattedInr} INR) has been confirmed.`,
    '',
    `Your clean, production-ready website for ${input.clientName} is attached directly to this email (${input.finalFilename}). You can open it immediately or publish it straight to your domain.`,
    '',
    `Project Summary: ${input.scopeSummary || input.niche}`,
    '',
    `Reply directly to this email anytime if you would like help going live or making quick updates.`,
    '',
    `Best regards,`,
    input.payeeName,
  ].join('\n');

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background:#f8fafc;color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px 24px;">
      <p style="margin:0 0 16px 0;">Hi ${safeFirst},</p>
      <p style="margin:0 0 16px 0;">Thank you! Payment for Invoice <strong>${safeInvoiceRef}</strong> (<strong>&#8377;${formattedInr} INR</strong>) has been confirmed.</p>
      <p style="margin:0 0 16px 0;">Your clean, production-ready website for <strong>${safeClient}</strong> is attached directly to this email as <strong>${safeFinalFile}</strong>. You can open it right away or publish it straight to your hosting.</p>

      <div style="background:#f8fafc;border-left:3px solid #16a34a;border-radius:6px;padding:12px 16px;margin:0 0 20px 0;">
        <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#15803d;margin-bottom:4px;">Delivered Scope</div>
        <div style="font-size:14px;color:#334155;">${safeScope}</div>
      </div>

      <p style="margin:0 0 20px 0;">Reply directly to this email anytime if you would like help publishing it live or making any quick updates.</p>

      <p style="margin:0;">Best regards,<br /><strong>${safePayee}</strong></p>
    </div>
  </div>
</body>
</html>`;

  return { subject, textBody, htmlBody };
}
