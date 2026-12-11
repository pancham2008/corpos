/**
 * CorpOS v4.2.0 Zero-Cost Map & Demand Prospect Finder (Raghav — sales-prospector).
 *
 * Discovery Sources (₹0/month default):
 *   1. OpenStreetMap Nominatim (geocoding) + Overpass API (local business listings)
 *      with User-Agent: CorpOS/2.0 and keyless ₹0 access.
 *   2. Public RSS/Atom/JSON demand feeds (all external text tagged EXTERNAL_UNTRUSTED
 *      and stripped of prompt-injection patterns).
 *   3. Optional env-only Google Places Text Search fallback ONLY when
 *      `process.env.CORPOS_GOOGLE_PLACES_KEY` is explicitly configured.
 *
 * Safety & Compliance:
 *   - Deduplicates against existing `crm_leads` (normalized company name / domain).
 *   - Permanently skips any domain, email, or phone linked to a `HARD_OPT_OUT`
 *     agency deal or `optedOut` CRM lead.
 *   - Generates 1-Click Google Maps URL for every listing.
 *   - 100% isomorphic TypeScript (zero Node built-ins).
 */

import { nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import type { DiscoveredProspect, ProspectDiscoveryReport } from '../core/types.ts';
import { assertSsrfSafeUrl, sanitizeUntrustedHtml } from './websiteAuditor.ts';

export const OSM_USER_AGENT = 'CorpOS/2.0 (+local-first-crm)';

const CATEGORY_OSM_FILTERS: Record<string, Array<{ key: string; value: string }>> = {
  dentist: [
    { key: 'amenity', value: 'dentist' },
    { key: 'healthcare', value: 'dentist' },
  ],
  clinic: [
    { key: 'amenity', value: 'clinic' },
    { key: 'healthcare', value: 'clinic' },
    { key: 'amenity', value: 'doctors' },
  ],
  gym: [
    { key: 'leisure', value: 'fitness_centre' },
    { key: 'leisure', value: 'sports_centre' },
  ],
  restaurant: [
    { key: 'amenity', value: 'restaurant' },
    { key: 'amenity', value: 'cafe' },
  ],
  real_estate: [
    { key: 'office', value: 'estate_agent' },
    { key: 'shop', value: 'estate_agent' },
  ],
  salon: [
    { key: 'shop', value: 'hairdresser' },
    { key: 'shop', value: 'beauty' },
  ],
};

export interface DiscoverProspectsOptions {
  city: string;
  category: string;
  limit?: number;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export interface ScanDemandFeedOptions {
  feedUrl: string;
  category: string;
  city?: string;
  limit?: number;
  fetchImpl?: typeof fetch;
  now?: Date;
}

function readEnv(
  env?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (env) return env;
  if (typeof process !== 'undefined' && process.env) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

export function buildGoogleMapsUrl(name: string, address: string): string {
  const query = `${String(name || '').trim()} ${String(address || '').trim()}`.trim();
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function normalizeName(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizePhoneDigits(raw: string | null | undefined): string {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-10) : '';
}

function extractDomain(rawUrlOrEmail: string | null | undefined): string {
  const value = String(rawUrlOrEmail || '').trim().toLowerCase();
  if (!value) return '';
  if (value.includes('@') && !value.includes('://')) {
    return value.split('@')[1]?.trim() || '';
  }
  try {
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    return new URL(withScheme).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

function collectSuppressionSets(orchestrator: CorpOSOrchestrator | null): {
  existingNames: Set<string>;
  existingDomains: Set<string>;
  optOutDomains: Set<string>;
  optOutEmails: Set<string>;
  optOutPhones: Set<string>;
  optOutNames: Set<string>;
} {
  const existingNames = new Set<string>();
  const existingDomains = new Set<string>();
  const optOutDomains = new Set<string>();
  const optOutEmails = new Set<string>();
  const optOutPhones = new Set<string>();
  const optOutNames = new Set<string>();

  if (!orchestrator) {
    return {
      existingNames,
      existingDomains,
      optOutDomains,
      optOutEmails,
      optOutPhones,
      optOutNames,
    };
  }

  const state = orchestrator.getState();

  for (const lead of state.crmLeads || []) {
    const normName = normalizeName(lead.companyName);
    if (normName) existingNames.add(normName);

    const emailMatch = `${lead.notes} ${lead.draftOutreach}`.match(
      /\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/i,
    );
    const email = emailMatch ? emailMatch[1].toLowerCase() : '';
    const domain = extractDomain(email);
    if (domain) existingDomains.add(domain);

    const phoneMatches = `${lead.notes} ${lead.draftOutreach}`.match(
      /(?:\+?\d[\d\s-]{7,16}\d)/g,
    );

    if (lead.optedOut) {
      if (normName) optOutNames.add(normName);
      if (email) optOutEmails.add(email);
      if (domain) optOutDomains.add(domain);
      for (const p of phoneMatches || []) {
        const d = normalizePhoneDigits(p);
        if (d) optOutPhones.add(d);
      }
    }
  }

  for (const deal of state.agencyDeals || []) {
    const normName = normalizeName(deal.clientName);
    const email = String(deal.contactEmail || '').trim().toLowerCase();
    const domain = extractDomain(email);
    if (normName) existingNames.add(normName);
    if (domain) existingDomains.add(domain);

    if (deal.optedOut || deal.status === 'HARD_OPT_OUT') {
      if (normName) optOutNames.add(normName);
      if (email) optOutEmails.add(email);
      if (domain) optOutDomains.add(domain);
      const phoneMatches = `${deal.requirementsText} ${deal.outreachBody}`.match(
        /(?:\+?\d[\d\s-]{7,16}\d)/g,
      );
      for (const p of phoneMatches || []) {
        const d = normalizePhoneDigits(p);
        if (d) optOutPhones.add(d);
      }
    }
  }

  return {
    existingNames,
    existingDomains,
    optOutDomains,
    optOutEmails,
    optOutPhones,
    optOutNames,
  };
}

function buildOverpassQuery(
  lat: number,
  lon: number,
  category: string,
  radiusMeters = 5000,
): string {
  const key = category.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const filters = CATEGORY_OSM_FILTERS[key] || [
    { key: 'amenity', value: key.replace(/[^a-z0-9_]/g, '') || 'clinic' },
    { key: 'shop', value: key.replace(/[^a-z0-9_]/g, '') || 'clinic' },
  ];

  const clauses = filters
    .map(
      (f) =>
        `  node["${f.key}"="${f.value}"](around:${radiusMeters},${lat},${lon});\n` +
        `  way["${f.key}"="${f.value}"](around:${radiusMeters},${lat},${lon});`,
    )
    .join('\n');

  return `[out:json][timeout:15];\n(\n${clauses}\n);\nout center 40;`;
}

function formatOsmAddress(tags: Record<string, string>, fallbackCity: string): string {
  const parts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'],
    tags['addr:city'] || fallbackCity,
    tags['addr:postcode'],
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : fallbackCity;
}

function filterAndDedupeProspects(
  orchestrator: CorpOSOrchestrator | null,
  rawCandidates: DiscoveredProspect[],
  limit: number,
): {
  discovered: DiscoveredProspect[];
  skippedDuplicates: number;
  skippedOptOut: number;
} {
  const sets = collectSuppressionSets(orchestrator);
  const seenNames = new Set<string>();
  const discovered: DiscoveredProspect[] = [];
  let skippedDuplicates = 0;
  let skippedOptOut = 0;

  for (const candidate of rawCandidates) {
    const normName = normalizeName(candidate.name);
    const domain =
      extractDomain(candidate.website) || extractDomain(candidate.email);
    const email = String(candidate.email || '').trim().toLowerCase();
    const phoneDigits = normalizePhoneDigits(candidate.phone);

    // 1. Permanent HARD_OPT_OUT check (domain, email, phone, or exact name)
    if (
      (normName && sets.optOutNames.has(normName)) ||
      (domain && sets.optOutDomains.has(domain)) ||
      (email && sets.optOutEmails.has(email)) ||
      (phoneDigits && sets.optOutPhones.has(phoneDigits))
    ) {
      skippedOptOut++;
      continue;
    }

    // 2. Deduplicate against existing CRM leads & current batch
    if (
      !normName ||
      seenNames.has(normName) ||
      sets.existingNames.has(normName) ||
      (domain && sets.existingDomains.has(domain))
    ) {
      skippedDuplicates++;
      continue;
    }

    seenNames.add(normName);
    discovered.push(candidate);
    if (discovered.length >= limit) break;
  }

  return { discovered, skippedDuplicates, skippedOptOut };
}

/**
 * Raghav (sales-prospector): Zero-cost OpenStreetMap Nominatim + Overpass discovery
 * (with optional env-only Google Places Text Search fallback if CORPOS_GOOGLE_PLACES_KEY is set).
 */
export async function discoverProspectsFromMap(
  orchestrator: CorpOSOrchestrator | null,
  options: DiscoverProspectsOptions,
): Promise<ProspectDiscoveryReport> {
  const city = String(options.city || '').trim();
  const category = String(options.category || '').trim();
  if (!city) throw new Error('City is required for map prospect discovery.');
  if (!category) throw new Error('Category is required for map prospect discovery.');

  const limit = Math.max(1, Math.min(50, options.limit ?? 15));
  const fetchedAt = (options.now ?? new Date()).toISOString() || nowIso();
  const env = readEnv(options.env);
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    throw new Error('No fetch implementation available for map prospect discovery.');
  }

  const googlePlacesKey = String(env.CORPOS_GOOGLE_PLACES_KEY || '').trim();
  const rawCandidates: DiscoveredProspect[] = [];
  let sourceUsed: 'openstreetmap' | 'google_places' = 'openstreetmap';

  if (googlePlacesKey) {
    sourceUsed = 'google_places';
    const textQuery = `${category} in ${city}`;
    const placesUrl = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(textQuery)}&key=${encodeURIComponent(googlePlacesKey)}`;
    const res = await fetchImpl(placesUrl, {
      method: 'GET',
      headers: { 'User-Agent': OSM_USER_AGENT },
    });
    if (!res.ok) {
      throw new Error(`Google Places search failed (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as {
      results?: Array<{
        name?: string;
        formatted_address?: string;
        geometry?: { location?: { lat?: number; lng?: number } };
        website?: string;
        formatted_phone_number?: string;
      }>;
    };
    for (const item of data.results || []) {
      const name = sanitizeUntrustedHtml(String(item.name || '')).cleanText.trim();
      if (!name) continue;
      const address = sanitizeUntrustedHtml(
        String(item.formatted_address || city),
      ).cleanText.trim();
      rawCandidates.push({
        name,
        category,
        address,
        phone: item.formatted_phone_number ? String(item.formatted_phone_number).trim() : null,
        website: item.website ? String(item.website).trim() : null,
        email: null,
        lat: typeof item.geometry?.location?.lat === 'number' ? item.geometry.location.lat : null,
        lon: typeof item.geometry?.location?.lng === 'number' ? item.geometry.location.lng : null,
        googleMapsUrl: buildGoogleMapsUrl(name, address),
        source: 'google_places',
        trustLevel: 'EXTERNAL_UNTRUSTED',
      });
    }
  } else {
    // Default strictly to keyless ₹0 OpenStreetMap Nominatim + Overpass API
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city)}`;
    const nomRes = await fetchImpl(nomUrl, {
      method: 'GET',
      headers: {
        'User-Agent': OSM_USER_AGENT,
        Accept: 'application/json',
      },
    });
    if (!nomRes.ok) {
      throw new Error(`OpenStreetMap Nominatim failed (HTTP ${nomRes.status}).`);
    }
    const nomJson = (await nomRes.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
    }>;
    const firstPlace = Array.isArray(nomJson) ? nomJson[0] : null;
    if (!firstPlace || !firstPlace.lat || !firstPlace.lon) {
      throw new Error(`Could not geocode city "${city}" via OpenStreetMap Nominatim.`);
    }

    const lat = Number(firstPlace.lat);
    const lon = Number(firstPlace.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`Invalid coordinates returned by Nominatim for "${city}".`);
    }

    const overpassQuery = buildOverpassQuery(lat, lon, category);
    const overRes = await fetchImpl('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'User-Agent': OSM_USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        Accept: 'application/json',
      },
      body: `data=${encodeURIComponent(overpassQuery)}`,
    });
    if (!overRes.ok) {
      throw new Error(`OpenStreetMap Overpass API failed (HTTP ${overRes.status}).`);
    }

    const overJson = (await overRes.json()) as {
      elements?: Array<{
        lat?: number;
        lon?: number;
        center?: { lat?: number; lon?: number };
        tags?: Record<string, string>;
      }>;
    };

    for (const el of overJson.elements || []) {
      const tags = el.tags || {};
      const rawName = tags.name || tags.brand || tags.operator;
      if (!rawName) continue;
      const name = sanitizeUntrustedHtml(rawName).cleanText.trim();
      const address = sanitizeUntrustedHtml(formatOsmAddress(tags, city)).cleanText.trim();
      const phone = tags.phone || tags['contact:phone'] || tags['contact:mobile'] || null;
      const website = tags.website || tags['contact:website'] || tags.url || null;
      const email = tags.email || tags['contact:email'] || null;
      const elLat = typeof el.lat === 'number' ? el.lat : el.center?.lat ?? null;
      const elLon = typeof el.lon === 'number' ? el.lon : el.center?.lon ?? null;

      rawCandidates.push({
        name,
        category,
        address,
        phone: phone ? String(phone).trim() : null,
        website: website ? String(website).trim() : null,
        email: email ? String(email).trim().toLowerCase() : null,
        lat: elLat,
        lon: elLon,
        googleMapsUrl: buildGoogleMapsUrl(name, address),
        source: 'openstreetmap',
        trustLevel: 'EXTERNAL_UNTRUSTED',
      });
    }
  }

  const { discovered, skippedDuplicates, skippedOptOut } = filterAndDedupeProspects(
    orchestrator,
    rawCandidates,
    limit,
  );

  if (orchestrator) {
    await orchestrator.appendAudit({
      actorId: 'sales-prospector',
      eventType: 'PROSPECT_DISCOVERED',
      targetId: `${city}:${category}`,
      outcome: 'ALLOW',
      details: `Raghav (Prospector) discovered ${discovered.length} ${category} prospects in ${city} via ${sourceUsed} (skippedDuplicates=${skippedDuplicates}, skippedOptOut=${skippedOptOut}, trust=EXTERNAL_UNTRUSTED).`,
    });
  }

  return {
    city,
    category,
    sourceUsed,
    discovered,
    skippedDuplicates,
    skippedOptOut,
    trustLevel: 'EXTERNAL_UNTRUSTED',
    fetchedAt,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Raghav (sales-prospector): Scan public RSS/Atom/JSON demand feeds
 * with Arjun SSRF check + prompt-injection stripping + EXTERNAL_UNTRUSTED tagging.
 */
export async function scanPublicDemandFeed(
  orchestrator: CorpOSOrchestrator | null,
  options: ScanDemandFeedOptions,
): Promise<ProspectDiscoveryReport> {
  const feedUrl = String(options.feedUrl || '').trim();
  const category = String(options.category || 'demand').trim();
  const city = String(options.city || 'Remote').trim();
  const limit = Math.max(1, Math.min(50, options.limit ?? 15));
  const fetchedAt = (options.now ?? new Date()).toISOString() || nowIso();

  const ssrf = assertSsrfSafeUrl(feedUrl);
  if (!ssrf.safe || !ssrf.normalizedUrl) {
    if (orchestrator) {
      await orchestrator.appendAudit({
        actorId: 'sec-appsec',
        eventType: 'SECURITY_DENY',
        targetId: feedUrl.slice(0, 120),
        outcome: 'DENY',
        details: `Arjun (AppSec) blocked demand feed URL "${feedUrl.slice(0, 120)}": ${ssrf.reason}`,
      });
    }
    throw new Error(`Demand feed URL blocked by SSRF guard: ${ssrf.reason}`);
  }

  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    throw new Error('No fetch implementation available for demand feed scan.');
  }

  const res = await fetchImpl(ssrf.normalizedUrl, {
    method: 'GET',
    redirect: 'manual',
    headers: { 'User-Agent': OSM_USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Demand feed fetch failed (HTTP ${res.status}).`);
  }

  const bodyText = await res.text();
  const rawCandidates: DiscoveredProspect[] = [];
  const trimmed = bodyText.trim();

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as
      | Array<{ title?: string; name?: string; url?: string; link?: string; location?: string }>
      | { items?: Array<{ title?: string; name?: string; url?: string; link?: string; location?: string }> };
    const items = Array.isArray(parsed) ? parsed : parsed.items || [];
    for (const item of items) {
      const rawTitle = String(item.title || item.name || '').trim();
      if (!rawTitle) continue;
      const cleanName = sanitizeUntrustedHtml(rawTitle).cleanText.trim();
      const addr = sanitizeUntrustedHtml(String(item.location || city)).cleanText.trim();
      const website = item.url || item.link || null;
      rawCandidates.push({
        name: cleanName,
        category,
        address: addr,
        phone: null,
        website,
        email: null,
        lat: null,
        lon: null,
        googleMapsUrl: buildGoogleMapsUrl(cleanName, addr),
        source: 'rss_demand',
        trustLevel: 'EXTERNAL_UNTRUSTED',
      });
    }
  } else {
    const itemRegex = /<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(bodyText)) !== null) {
      const block = match[1];
      const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const linkMatch =
        block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ||
        block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
      const rawTitle = titleMatch ? decodeXmlEntities(titleMatch[1]).trim() : '';
      if (!rawTitle) continue;
      const cleanName = sanitizeUntrustedHtml(rawTitle).cleanText.trim();
      const website = linkMatch ? decodeXmlEntities(linkMatch[1]).trim() : null;
      rawCandidates.push({
        name: cleanName,
        category,
        address: city,
        phone: null,
        website,
        email: null,
        lat: null,
        lon: null,
        googleMapsUrl: buildGoogleMapsUrl(cleanName, city),
        source: 'rss_demand',
        trustLevel: 'EXTERNAL_UNTRUSTED',
      });
    }
  }

  const { discovered, skippedDuplicates, skippedOptOut } = filterAndDedupeProspects(
    orchestrator,
    rawCandidates,
    limit,
  );

  if (orchestrator) {
    await orchestrator.appendAudit({
      actorId: 'sales-prospector',
      eventType: 'PROSPECT_DISCOVERED',
      targetId: ssrf.normalizedUrl.slice(0, 120),
      outcome: 'ALLOW',
      details: `Raghav scanned public demand feed (${discovered.length} leads, skippedDuplicates=${skippedDuplicates}, skippedOptOut=${skippedOptOut}, trust=EXTERNAL_UNTRUSTED).`,
    });
  }

  return {
    city,
    category,
    sourceUsed: 'rss_demand',
    discovered,
    skippedDuplicates,
    skippedOptOut,
    trustLevel: 'EXTERNAL_UNTRUSTED',
    fetchedAt,
  };
}
