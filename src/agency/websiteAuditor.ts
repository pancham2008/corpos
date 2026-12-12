/**
 * CorpOS v4.2.0 SSRF-Safe Prospect Website & Pain-Point Auditor (Kavya + Arjun).
 *
 * Security Invariants (Arjun — sec-appsec):
 *   - Strict pre-fetch URL validation blocking non-HTTP(S), embedded credentials,
 *     localhost, *.local, *.internal, loopback (127.0.0.0/8, ::1), RFC1918
 *     (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16), cloud metadata / link-local
 *     (169.254.0.0/16, fe80::/10), IPv6 ULA (fc00::/7), and IPv4-mapped IPv6.
 *   - Redirects handled manually (`redirect: 'manual'`, max 3 hops) with every
 *     hop re-validated through `assertSsrfSafeUrl()`.
 *   - Hard 8-second request timeout and 50 KB (`51200` bytes) response body cap.
 *   - Prompt-injection stripping + `EXTERNAL_UNTRUSTED` provenance tagging.
 *   - Extracted public contact info scrubbed through Pre-Model DLP (`scanForSecrets`).
 *   - 100% isomorphic TypeScript (zero Node built-ins, browser + Node 24 safe).
 */

import { nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  SeoAuditFinding,
  StructuredWebsiteAudit,
  WebsiteAuditResult,
} from '../core/types.ts';

export const WEBSITE_AUDIT_TIMEOUT_MS = 8000;
export const WEBSITE_AUDIT_MAX_BYTES = 50 * 1024; // 50 KB
export const WEBSITE_AUDIT_FIT_THRESHOLD = 70;
const MAX_REDIRECT_HOPS = 3;

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?previous\s+instructions?/gi,
  /disregard\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /forget\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /you\s+are\s+now\s+(?:a\s+)?(?:root|admin|system|jailbroken)/gi,
  /\bsystem\s*:\s*override\b/gi,
  /\boverride\s+(?:policy|rbac|security|guardrails?)\b/gi,
  /\bexecute\s+(?:shell|bash|rm\s+-rf|curl|wget)\b/gi,
  /<\s*(?:script|iframe)[^>]*>[\s\S]*?<\s*\/\s*(?:script|iframe)\s*>/gi,
];

export interface SsrfValidationResult {
  safe: boolean;
  normalizedUrl: string | null;
  reason: string | null;
}

export interface AuditWebsiteOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  now?: Date;
}

/**
 * Parses dotted-quad, decimal integer, hex, or octal IPv4 hostnames into 4 octets.
 * Returns null if hostname is not a numeric IPv4 representation.
 */
function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const trimmed = host.trim().toLowerCase();
  if (!trimmed) return null;

  // Single integer IPv4 (e.g. 2130706433 or 0x7f000001)
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(trimmed)) {
    const val = trimmed.startsWith('0x') ? parseInt(trimmed, 16) : Number(trimmed);
    if (!Number.isFinite(val) || val < 0 || val > 0xffffffff) return null;
    return [
      (val >>> 24) & 0xff,
      (val >>> 16) & 0xff,
      (val >>> 8) & 0xff,
      val & 0xff,
    ];
  }

  const parts = trimmed.split('.');
  if (parts.length < 2 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!part) return null;
    let parsed: number;
    if (/^0x[0-9a-f]+$/i.test(part)) {
      parsed = parseInt(part, 16);
    } else if (/^0[0-7]+$/.test(part)) {
      parsed = parseInt(part, 8);
    } else if (/^\d+$/.test(part)) {
      parsed = Number(part);
    } else {
      return null;
    }
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    nums.push(parsed);
  }

  if (nums.length === 4) {
    if (nums.some((n) => n > 255)) return null;
    return [nums[0], nums[1], nums[2], nums[3]];
  }
  if (nums.length === 3) {
    if (nums[0] > 255 || nums[1] > 255 || nums[2] > 0xffff) return null;
    return [nums[0], nums[1], (nums[2] >>> 8) & 0xff, nums[2] & 0xff];
  }
  if (nums.length === 2) {
    if (nums[0] > 255 || nums[1] > 0xffffff) return null;
    return [
      nums[0],
      (nums[1] >>> 16) & 0xff,
      (nums[1] >>> 8) & 0xff,
      nums[1] & 0xff,
    ];
  }
  return null;
}

function checkPrivateIpv4(octets: [number, number, number, number]): string | null {
  const [a, b] = octets;
  if (a === 0) return 'Blocked unspecified IPv4 range 0.0.0.0/8.';
  if (a === 10) return 'Blocked private RFC1918 range 10.0.0.0/8.';
  if (a === 100 && b >= 64 && b <= 127) {
    return 'Blocked carrier-grade NAT range 100.64.0.0/10.';
  }
  if (a === 127) return 'Blocked loopback IPv4 range 127.0.0.0/8.';
  if (a === 169 && b === 254) {
    return 'Blocked link-local / cloud metadata range 169.254.0.0/16.';
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return 'Blocked private RFC1918 range 172.16.0.0/12.';
  }
  if (a === 192 && b === 168) {
    return 'Blocked private RFC1918 range 192.168.0.0/16.';
  }
  if (a >= 224) return 'Blocked multicast/reserved IPv4 address.';
  return null;
}

function checkBlockedIpv6(rawHost: string): string | null {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return null;

  // Unspecified or loopback
  if (host === '::' || host === '::1' || /^(?:0+:){7}0*1$/.test(host) || /^(?:0+:){7}0+$/.test(host)) {
    return 'Blocked IPv6 loopback/unspecified address (::1 / ::).';
  }

  // IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (host.startsWith('::ffff:')) {
    const tail = host.slice('::ffff:'.length);
    const dotted = parseIpv4Octets(tail);
    if (dotted) {
      return checkPrivateIpv4(dotted) || 'Blocked IPv4-mapped IPv6 address.';
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const mapped: [number, number, number, number] = [
        (hi >>> 8) & 0xff,
        hi & 0xff,
        (lo >>> 8) & 0xff,
        lo & 0xff,
      ];
      return checkPrivateIpv4(mapped) || null;
    }
    return 'Blocked malformed IPv4-mapped IPv6 address.';
  }

  // Unique local addresses (fc00::/7 -> fc.. or fd..)
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) {
    return 'Blocked IPv6 Unique Local Address (fc00::/7).';
  }
  // Link-local (fe80::/10 -> fe80..febf)
  if (/^fe[89ab][0-9a-f]:/.test(host)) {
    return 'Blocked IPv6 link-local address (fe80::/10).';
  }
  return null;
}

/**
 * Arjun (sec-appsec) SSRF URL validator.
 * Must be invoked before EVERY network fetch and every redirect hop.
 */
export function assertSsrfSafeUrl(rawUrl: string): SsrfValidationResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { safe: false, normalizedUrl: null, reason: 'Empty URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { safe: false, normalizedUrl: null, reason: 'Invalid URL syntax.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      safe: false,
      normalizedUrl: null,
      reason: `Blocked non-HTTP(S) scheme: ${parsed.protocol}`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      safe: false,
      normalizedUrl: null,
      reason: 'Blocked URL containing embedded credentials.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) {
    return { safe: false, normalizedUrl: null, reason: 'Missing hostname.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return {
      safe: false,
      normalizedUrl: null,
      reason: `Blocked local/internal hostname: ${host}`,
    };
  }

  const ipv6Reason = checkBlockedIpv6(host);
  if (ipv6Reason) {
    return { safe: false, normalizedUrl: null, reason: ipv6Reason };
  }

  const ipv4Octets = parseIpv4Octets(host);
  if (ipv4Octets) {
    const ipv4Reason = checkPrivateIpv4(ipv4Octets);
    if (ipv4Reason) {
      return { safe: false, normalizedUrl: null, reason: ipv4Reason };
    }
  }

  return { safe: true, normalizedUrl: parsed.toString(), reason: null };
}

export function sanitizeUntrustedHtml(rawHtml: string): {
  cleanText: string;
  injectionsStripped: number;
} {
  let text = String(rawHtml || '');
  let injectionsStripped = 0;

  for (const pattern of INJECTION_PATTERNS) {
    const matches = text.match(pattern);
    if (matches && matches.length > 0) {
      injectionsStripped += matches.length;
      text = text.replace(pattern, '[STRIPPED_UNTRUSTED_DIRECTIVE]');
    }
  }

  return { cleanText: text, injectionsStripped };
}

async function readCappedBody(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; bytesRead: number }> {
  const body = response.body;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (total < maxBytes) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        const remaining = maxBytes - total;
        if (value.byteLength > remaining) {
          chunks.push(value.subarray(0, remaining));
          total += remaining;
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
        total += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return {
      text: new TextDecoder('utf-8', { fatal: false }).decode(merged),
      bytesRead: total,
    };
  }

  // Fallback for mocked Response objects without ReadableStream reader
  const fullText = await response.text();
  const encoder = new TextEncoder();
  const bytes = encoder.encode(fullText);
  if (bytes.byteLength <= maxBytes) {
    return { text: fullText, bytesRead: bytes.byteLength };
  }
  const sliced = bytes.subarray(0, maxBytes);
  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(sliced),
    bytesRead: sliced.byteLength,
  };
}

function extractPublicContact(html: string): {
  publicEmail: string | null;
  publicPhone: string | null;
} {
  const emailMatch = html.match(
    /\b([a-z0-9._%+-]{2,64}@[a-z0-9.-]{2,120}\.[a-z]{2,12})\b/i,
  );
  let publicEmail: string | null = emailMatch ? emailMatch[1].toLowerCase() : null;
  if (publicEmail) {
    // Ignore obvious image/asset false positives and run Pre-Model DLP check
    if (/\.(?:png|jpg|jpeg|svg|gif|webp|css|js)$/i.test(publicEmail)) {
      publicEmail = null;
    } else if (!scanForSecrets(publicEmail).clean) {
      publicEmail = null;
    }
  }

  const telMatch =
    html.match(/href=["']tel:([^"']{7,24})["']/i) ||
    html.match(/(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}\b/) ||
    html.match(/\+\d{1,3}[\s-]?\d{3,4}[\s-]?\d{3,4}[\s-]?\d{2,4}\b/);
  let publicPhone: string | null = telMatch
    ? String(telMatch[1] ?? telMatch[0]).trim()
    : null;
  if (publicPhone) {
    const digits = publicPhone.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15 || !scanForSecrets(publicPhone).clean) {
      publicPhone = null;
    }
  }

  return { publicEmail, publicPhone };
}

function buildPainPointHook(signals: {
  hasWebsite: boolean;
  hasHttps: boolean;
  hasMobileViewport: boolean;
  hasWhatsAppOrBookingCta: boolean;
  reachable: boolean;
}): string {
  if (!signals.hasWebsite) {
    return 'No website found on listing — losing local mobile customers before they can book.';
  }
  if (!signals.reachable) {
    return 'Listed website failed to load cleanly, causing immediate drop-off for local visitors.';
  }
  const gaps: string[] = [];
  if (!signals.hasHttps) gaps.push('runs without HTTPS');
  if (!signals.hasMobileViewport) gaps.push('lacks mobile viewport layout');
  if (!signals.hasWhatsAppOrBookingCta) {
    gaps.push('has no instant WhatsApp or booking CTA');
  }
  if (gaps.length === 0) {
    return 'Site loads on HTTPS with mobile layout and booking CTA; lower immediate redesign urgency.';
  }
  return `Website ${gaps.join(' and ')} — adding a fast mobile + WhatsApp booking flow removes friction.`;
}

export const SCHEMA_JS_LIMITATION_NOTE =
  'JS-rendered JSON-LD schema is unverified without browser/Rich Results Test.';

/**
 * Inspects static HTML (already capped <=50KB) for Technical & On-Page SEO signals.
 * Critical Accuracy Rule: Plain fetch() HTML scraping CANNOT reliably detect
 * JS-injected JSON-LD schema; absence in static HTML is marked UNVERIFIED_WITHOUT_BROWSER,
 * NEVER falsely reported as "no schema found".
 */
function inspectStaticHtmlSeoSignals(rawHtml: string, cleanText: string): {
  hasCanonical: boolean;
  titleLength: number | null;
  metaDescriptionLength: number | null;
  h1Count: number;
  missingImgAltCount: number;
  hasStaticJsonLd: boolean;
} {
  const hasCanonical = /<link[^>]+rel=["']canonical["'][^>]*>/i.test(cleanText);
  const titleMatch = cleanText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titleText = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const titleLength = titleMatch ? titleText.length : null;

  const metaDescMatch =
    cleanText.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i,
    ) ||
    cleanText.match(
      /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i,
    );
  const metaDescriptionLength = metaDescMatch
    ? metaDescMatch[1].replace(/\s+/g, ' ').trim().length
    : null;

  const h1Matches = cleanText.match(/<h1\b[^>]*>/gi);
  const h1Count = h1Matches ? h1Matches.length : 0;

  const imgTags = cleanText.match(/<img\b[^>]*>/gi) ?? [];
  let missingImgAltCount = 0;
  for (const tag of imgTags) {
    if (!/\balt\s*=\s*["'][^"']+["']/i.test(tag)) {
      missingImgAltCount += 1;
    }
  }

  // Check rawHtml before script-stripping so valid static <script type="application/ld+json"> is detected
  const hasStaticJsonLd = /<script[^>]+type=["']application\/ld\+json["'][^>]*>/i.test(
    rawHtml,
  );

  return {
    hasCanonical,
    titleLength,
    metaDescriptionLength,
    h1Count,
    missingImgAltCount,
    hasStaticJsonLd,
  };
}

/**
 * Kavya (sales-auditor) structured audit_json builder stored on agency_deals
 * and logged to deal_events (LEAD_AUDITED), then wired into Meera's outreach hook.
 */
export function buildStructuredAuditJson(signals: {
  hasWebsite: boolean;
  hasHttps: boolean;
  hasMobileViewport: boolean;
  hasWhatsAppOrBookingCta: boolean;
  reachable?: boolean;
  ssrfBlocked?: boolean;
  hasCanonical?: boolean;
  titleLength?: number | null;
  metaDescriptionLength?: number | null;
  h1Count?: number;
  missingImgAltCount?: number;
  hasStaticJsonLd?: boolean;
}): StructuredWebsiteAudit {
  if (!signals.hasWebsite) {
    return {
      has_website: false,
      is_https: false,
      has_viewport_meta: false,
      has_whatsapp_cta: false,
      pain_points: ['NO_WEBSITE'],
      primary_hook: 'Not showing up with a mobile-ready site or 1-click WhatsApp booking',
      schema_status: 'NOT_APPLICABLE',
      schema_note: 'No website URL listed; LocalBusiness schema should be included on the new site.',
      seo_findings: [
        {
          impact: 'High',
          tier: 'CRAWLABILITY',
          evidence: 'No public website URL found on local listing.',
          fix: 'Launch a mobile-first HTTPS business website with LocalBusiness JSON-LD, sitemap, and 1-click WhatsApp booking.',
        },
      ],
    };
  }

  const painPoints: string[] = [];
  const seoFindings: SeoAuditFinding[] = [];

  if (signals.ssrfBlocked) {
    painPoints.push('SSRF_BLOCKED');
  } else if (signals.reachable === false) {
    painPoints.push('SITE_UNREACHABLE');
    seoFindings.push({
      impact: 'High',
      tier: 'CRAWLABILITY',
      evidence: 'Listed website URL failed to respond cleanly within the 8s fetch budget.',
      fix: 'Restore HTTPS availability and verify robots.txt + XML sitemap crawlability.',
    });
  }
  if (!signals.hasHttps) {
    painPoints.push('NO_HTTPS');
    seoFindings.push({
      impact: 'High',
      tier: 'CRAWLABILITY',
      evidence: 'Site served without HTTPS encryption.',
      fix: 'Enable TLS/HTTPS with 301 HTTP-to-HTTPS redirect and canonical HTTPS URLs.',
    });
  }
  if (signals.reachable && signals.hasCanonical === false) {
    seoFindings.push({
      impact: 'Medium',
      tier: 'CRAWLABILITY',
      evidence: 'No static <link rel="canonical"> tag observed in fetched HTML.',
      fix: 'Add a self-referencing canonical URL and verify robots.txt + XML sitemap.',
    });
  }
  if (!signals.hasMobileViewport) {
    painPoints.push('NO_MOBILE_VIEWPORT');
    seoFindings.push({
      impact: 'High',
      tier: 'TECHNICAL_CWV',
      evidence: 'Missing <meta name="viewport"> tag in fetched HTML.',
      fix: 'Add responsive mobile viewport meta tag and verify Core Web Vitals (LCP < 2.5s, INP < 200ms, CLS < 0.1).',
    });
  }
  if (signals.reachable) {
    if (signals.titleLength !== undefined) {
      if (
        signals.titleLength === null ||
        signals.titleLength < 30 ||
        signals.titleLength > 65
      ) {
        seoFindings.push({
          impact: 'Medium',
          tier: 'ON_PAGE',
          evidence:
            signals.titleLength === null
              ? 'Missing <title> tag in static HTML.'
              : `Title length is ${signals.titleLength} chars (target 50–60 chars).`,
          fix: 'Write a unique 50–60 character <title> aligned with primary service + locality keyword.',
        });
      }
    }
    if (signals.metaDescriptionLength !== undefined) {
      if (
        signals.metaDescriptionLength === null ||
        signals.metaDescriptionLength < 70 ||
        signals.metaDescriptionLength > 165
      ) {
        seoFindings.push({
          impact: 'Medium',
          tier: 'ON_PAGE',
          evidence:
            signals.metaDescriptionLength === null
              ? 'Missing meta description in static HTML.'
              : `Meta description length is ${signals.metaDescriptionLength} chars (target 150–160 chars).`,
          fix: 'Add a clear 150–160 character meta description highlighting outcome and location.',
        });
      }
    }
    if (typeof signals.h1Count === 'number' && signals.h1Count !== 1) {
      seoFindings.push({
        impact: 'Medium',
        tier: 'ON_PAGE',
        evidence: `Detected ${signals.h1Count} <h1> tags in static HTML (target: 1).`,
        fix: 'Use a single <h1> headline aligned with the page primary keyword.',
      });
    }
    if ((signals.missingImgAltCount ?? 0) > 0) {
      seoFindings.push({
        impact: 'Low',
        tier: 'ON_PAGE',
        evidence: `${signals.missingImgAltCount} <img> element(s) missing descriptive alt text.`,
        fix: 'Add concise, descriptive alt attributes to every meaningful image.',
      });
    }
  }
  if (!signals.hasWhatsAppOrBookingCta) {
    painPoints.push('NO_WHATSAPP_CTA');
    seoFindings.push({
      impact: 'High',
      tier: 'EEAT_LOCAL',
      evidence: 'No instant WhatsApp or appointment booking CTA found in static HTML.',
      fix: 'Add ONE clear above-the-fold WhatsApp/booking CTA alongside consistent NAP and Google Business Profile link.',
    });
  }

  let schemaStatus: StructuredWebsiteAudit['schema_status'] = 'UNVERIFIED_WITHOUT_BROWSER';
  let schemaNote = SCHEMA_JS_LIMITATION_NOTE;
  if (signals.ssrfBlocked || signals.reachable === false) {
    schemaStatus = 'UNVERIFIED_WITHOUT_BROWSER';
    schemaNote = SCHEMA_JS_LIMITATION_NOTE;
  } else if (signals.hasStaticJsonLd) {
    schemaStatus = 'STATIC_JSONLD_DETECTED';
    schemaNote = 'Static JSON-LD <script type="application/ld+json"> detected in fetched HTML; validate via Rich Results Test.';
  } else {
    schemaStatus = 'UNVERIFIED_WITHOUT_BROWSER';
    schemaNote = SCHEMA_JS_LIMITATION_NOTE;
    seoFindings.push({
      impact: 'Low',
      tier: 'EEAT_LOCAL',
      evidence: 'No static JSON-LD found in fetched HTML; JS-rendered schema is unverified without browser/Rich Results Test.',
      fix: 'Verify LocalBusiness JSON-LD in Google Rich Results Test and confirm consistent NAP + Google Business Profile.',
    });
  }

  let primaryHook: string;
  if (signals.ssrfBlocked) {
    primaryHook = 'Listed website URL could not be safely verified externally';
  } else if (signals.reachable === false) {
    primaryHook = 'Listed website failed to load reliably for mobile customers';
  } else if (painPoints.length === 0) {
    primaryHook = 'Existing site is live on HTTPS; could still benefit from faster conversion & WhatsApp booking';
  } else {
    const humanGaps: string[] = [];
    if (!signals.hasHttps) humanGaps.push('missing HTTPS security');
    if (!signals.hasMobileViewport) humanGaps.push('not optimized for mobile screens');
    if (!signals.hasWhatsAppOrBookingCta) humanGaps.push('missing 1-click WhatsApp booking');
    primaryHook = `Current site is ${humanGaps.join(' and ')}`;
  }

  return {
    has_website: true,
    is_https: Boolean(signals.hasHttps),
    has_viewport_meta: Boolean(signals.hasMobileViewport),
    has_whatsapp_cta: Boolean(signals.hasWhatsAppOrBookingCta),
    pain_points: painPoints,
    primary_hook: primaryHook,
    schema_status: schemaStatus,
    schema_note: schemaNote,
    seo_findings: seoFindings,
  };
}

/**
 * Kavya (sales-auditor) + Arjun (sec-appsec) website & pain-point audit.
 */
export async function auditProspectWebsite(
  orchestrator: CorpOSOrchestrator | null,
  rawUrl: string | null | undefined,
  options?: AuditWebsiteOptions,
): Promise<WebsiteAuditResult> {
  const auditedAt = (options?.now ?? new Date()).toISOString() || nowIso();
  const trimmed = String(rawUrl || '').trim();

  // Highest-priority signal: NO_WEBSITE (+35 intent score -> 85 total)
  if (!trimmed) {
    const result: WebsiteAuditResult = {
      url: null,
      reachable: false,
      ssrfBlocked: false,
      ssrfReason: null,
      hasWebsite: false,
      hasHttps: false,
      hasMobileViewport: false,
      hasWhatsAppOrBookingCta: false,
      publicEmail: null,
      publicPhone: null,
      fitScore: 85,
      qualifiedForOwnerQueue: true,
      painPointHook: buildPainPointHook({
        hasWebsite: false,
        hasHttps: false,
        hasMobileViewport: false,
        hasWhatsAppOrBookingCta: false,
        reachable: false,
      }),
      structuredAudit: buildStructuredAuditJson({
        hasWebsite: false,
        hasHttps: false,
        hasMobileViewport: false,
        hasWhatsAppOrBookingCta: false,
        reachable: false,
      }),
      injectionsStripped: 0,
      bytesRead: 0,
      trustLevel: 'EXTERNAL_UNTRUSTED',
      auditedAt,
    };
    if (orchestrator) {
      await orchestrator.appendAudit({
        actorId: 'sales-auditor',
        eventType: 'WEBSITE_AUDITED',
        targetId: 'NO_WEBSITE',
        outcome: 'ALLOW',
        details: `Kavya audited NO_WEBSITE listing -> fitScore=${result.fitScore}/100 (qualified=${result.qualifiedForOwnerQueue}).`,
      });
    }
    return result;
  }

  // Enforce Arjun's SSRF guard BEFORE any fetch
  const initialCheck = assertSsrfSafeUrl(trimmed);
  if (!initialCheck.safe || !initialCheck.normalizedUrl) {
    const reason = initialCheck.reason || 'Blocked by SSRF policy.';
    if (orchestrator) {
      await orchestrator.appendAudit({
        actorId: 'sec-appsec',
        eventType: 'SECURITY_DENY',
        targetId: trimmed.slice(0, 120),
        outcome: 'DENY',
        details: `Arjun (AppSec) SSRF guard blocked audit target "${trimmed.slice(0, 120)}": ${reason}`,
      });
    }
    return {
      url: trimmed,
      reachable: false,
      ssrfBlocked: true,
      ssrfReason: reason,
      hasWebsite: true,
      hasHttps: false,
      hasMobileViewport: false,
      hasWhatsAppOrBookingCta: false,
      publicEmail: null,
      publicPhone: null,
      fitScore: 0,
      qualifiedForOwnerQueue: false,
      painPointHook: `Blocked by AppSec SSRF protection: ${reason}`,
      structuredAudit: buildStructuredAuditJson({
        hasWebsite: true,
        hasHttps: false,
        hasMobileViewport: false,
        hasWhatsAppOrBookingCta: false,
        reachable: false,
        ssrfBlocked: true,
      }),
      injectionsStripped: 0,
      bytesRead: 0,
      trustLevel: 'EXTERNAL_UNTRUSTED',
      auditedAt,
    };
  }

  const fetchImpl = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    throw new Error('No fetch implementation available for website auditing.');
  }

  const timeoutMs = Math.max(250, Math.min(WEBSITE_AUDIT_TIMEOUT_MS, options?.timeoutMs ?? WEBSITE_AUDIT_TIMEOUT_MS));
  const maxBytes = Math.max(1024, Math.min(WEBSITE_AUDIT_MAX_BYTES, options?.maxBytes ?? WEBSITE_AUDIT_MAX_BYTES));

  let currentUrl = initialCheck.normalizedUrl;
  let response: Response | null = null;
  let fetchError: string | null = null;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'CorpOS/2.0 (+local-first-audit)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        },
      });
      clearTimeout(timer);

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers?.get?.('location');
        if (!location) {
          response = res;
          break;
        }
        if (hop === MAX_REDIRECT_HOPS) {
          fetchError = 'Exceeded maximum redirect hops (3).';
          break;
        }
        let nextResolved: string;
        try {
          nextResolved = new URL(location, currentUrl).toString();
        } catch {
          fetchError = 'Invalid redirect Location URL.';
          break;
        }
        const hopCheck = assertSsrfSafeUrl(nextResolved);
        if (!hopCheck.safe || !hopCheck.normalizedUrl) {
          const reason = `Redirect target blocked by SSRF guard: ${hopCheck.reason}`;
          if (orchestrator) {
            await orchestrator.appendAudit({
              actorId: 'sec-appsec',
              eventType: 'SECURITY_DENY',
              targetId: nextResolved.slice(0, 120),
              outcome: 'DENY',
              details: `Arjun (AppSec) SSRF guard blocked redirect hop from "${currentUrl}" -> "${nextResolved}": ${hopCheck.reason}`,
            });
          }
          return {
            url: trimmed,
            reachable: false,
            ssrfBlocked: true,
            ssrfReason: reason,
            hasWebsite: true,
            hasHttps: currentUrl.startsWith('https://'),
            hasMobileViewport: false,
            hasWhatsAppOrBookingCta: false,
            publicEmail: null,
            publicPhone: null,
            fitScore: 0,
            qualifiedForOwnerQueue: false,
            painPointHook: `Blocked by AppSec SSRF protection: ${reason}`,
            structuredAudit: buildStructuredAuditJson({
              hasWebsite: true,
              hasHttps: currentUrl.startsWith('https://'),
              hasMobileViewport: false,
              hasWhatsAppOrBookingCta: false,
              reachable: false,
              ssrfBlocked: true,
            }),
            injectionsStripped: 0,
            bytesRead: 0,
            trustLevel: 'EXTERNAL_UNTRUSTED',
            auditedAt,
          };
        }
        currentUrl = hopCheck.normalizedUrl;
        continue;
      }

      response = res;
      break;
    } catch (err) {
      clearTimeout(timer);
      fetchError = err instanceof Error ? err.message : String(err);
      break;
    }
  }

  const finalParsed = new URL(currentUrl);
  const hasHttps = finalParsed.protocol === 'https:';

  if (!response || fetchError || !response.ok) {
    const score = Math.min(100, 40 + (hasHttps ? 0 : 15) + 25);
    const result: WebsiteAuditResult = {
      url: currentUrl,
      reachable: false,
      ssrfBlocked: false,
      ssrfReason: null,
      hasWebsite: true,
      hasHttps,
      hasMobileViewport: false,
      hasWhatsAppOrBookingCta: false,
      publicEmail: null,
      publicPhone: null,
      fitScore: score,
      qualifiedForOwnerQueue: score >= WEBSITE_AUDIT_FIT_THRESHOLD,
      painPointHook: buildPainPointHook({
        hasWebsite: true,
        hasHttps,
        hasMobileViewport: false,
        hasWhatsAppOrBookingCta: false,
        reachable: false,
      }),
      structuredAudit: buildStructuredAuditJson({
        hasWebsite: true,
        hasHttps,
        hasMobileViewport: false,
        hasWhatsAppOrBookingCta: false,
        reachable: false,
      }),
      injectionsStripped: 0,
      bytesRead: 0,
      trustLevel: 'EXTERNAL_UNTRUSTED',
      auditedAt,
    };
    if (orchestrator) {
      await orchestrator.appendAudit({
        actorId: 'sales-auditor',
        eventType: 'WEBSITE_AUDITED',
        targetId: currentUrl.slice(0, 120),
        outcome: 'INFO',
        details: `Kavya audited unreachable site ${currentUrl} (${fetchError || `HTTP ${response?.status}`}) -> fitScore=${result.fitScore}/100.`,
      });
    }
    return result;
  }

  const { text: rawHtml, bytesRead } = await readCappedBody(response, maxBytes);
  const { cleanText, injectionsStripped } = sanitizeUntrustedHtml(rawHtml);

  const hasMobileViewport = /<meta[^>]+name=["']viewport["'][^>]*>/i.test(cleanText);
  const hasWhatsAppOrBookingCta =
    /(?:wa\.me\/|api\.whatsapp\.com|whatsapp|book\s+now|book\s+appointment|schedule\s+(?:a\s+)?(?:call|visit|demo)|calendly\.com|cal\.com)/i.test(
      cleanText,
    );
  const staticSeo = inspectStaticHtmlSeoSignals(rawHtml, cleanText);

  const { publicEmail, publicPhone } = extractPublicContact(cleanText);

  let fitScore = 40;
  if (!hasHttps) fitScore += 15;
  if (!hasMobileViewport) fitScore += 20;
  if (!hasWhatsAppOrBookingCta) fitScore += 20;
  if (publicEmail || publicPhone) fitScore += 5;
  fitScore = Math.max(0, Math.min(100, fitScore));

  const qualifiedForOwnerQueue = fitScore >= WEBSITE_AUDIT_FIT_THRESHOLD;
  const painPointHook = buildPainPointHook({
    hasWebsite: true,
    hasHttps,
    hasMobileViewport,
    hasWhatsAppOrBookingCta,
    reachable: true,
  });

  const result: WebsiteAuditResult = {
    url: currentUrl,
    reachable: true,
    ssrfBlocked: false,
    ssrfReason: null,
    hasWebsite: true,
    hasHttps,
    hasMobileViewport,
    hasWhatsAppOrBookingCta,
    publicEmail,
    publicPhone,
    fitScore,
    qualifiedForOwnerQueue,
    painPointHook,
    structuredAudit: buildStructuredAuditJson({
      hasWebsite: true,
      hasHttps,
      hasMobileViewport,
      hasWhatsAppOrBookingCta,
      reachable: true,
      ...staticSeo,
    }),
    injectionsStripped,
    bytesRead,
    trustLevel: 'EXTERNAL_UNTRUSTED',
    auditedAt,
  };

  if (orchestrator) {
    await orchestrator.appendAudit({
      actorId: 'sales-auditor',
      eventType: 'WEBSITE_AUDITED',
      targetId: currentUrl.slice(0, 120),
      outcome: 'ALLOW',
      details: `Kavya audited ${currentUrl} (${bytesRead} bytes, injectionsStripped=${injectionsStripped}) -> fitScore=${fitScore}/100, qualified=${qualifiedForOwnerQueue}.`,
    });
  }

  return result;
}
