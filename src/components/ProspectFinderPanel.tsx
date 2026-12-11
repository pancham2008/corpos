import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  MapPin,
  MessageCircle,
  Search,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  AgencyActionResult,
  DiscoveredProspect,
  ProspectDiscoveryReport,
  WebsiteAuditResult,
} from '../core/types.ts';
import type { DiscoverAgencyLeadInput } from '../business/agencyPipeline.ts';
import { buildWaMeLink } from '../integrations/whatsapp.ts';

export interface AuditedProspectItem {
  prospect: DiscoveredProspect;
  audit: WebsiteAuditResult;
}

export interface ProspectDiscoveryBatch {
  report: ProspectDiscoveryReport;
  items: AuditedProspectItem[];
  usedSandboxFallback: boolean;
  fallbackReason?: string;
}

interface ProspectFinderPanelProps {
  busy: boolean;
  emergencyStopped: boolean;
  onDiscoverProspects: (input: {
    city: string;
    category: string;
  }) => Promise<ProspectDiscoveryBatch | null>;
  onDiscoverAgencyDeal: (
    input: DiscoverAgencyLeadInput,
  ) => Promise<AgencyActionResult | null>;
  onAddLead: (input: {
    companyName: string;
    contactName?: string;
    notes?: string;
    score?: number;
    consentGranted?: boolean;
    optedOut?: boolean;
  }) => Promise<void>;
  onNotice: (msg: string) => void;
}

const QUICK_CATEGORIES = ['dentist', 'gym', 'clinic', 'salon', 'restaurant'] as const;

export const ProspectFinderPanel: React.FC<ProspectFinderPanelProps> = ({
  busy,
  emergencyStopped,
  onDiscoverProspects,
  onDiscoverAgencyDeal,
  onAddLead,
  onNotice,
}) => {
  const [city, setCity] = useState('Pimpri-Chinchwad');
  const [category, setCategory] = useState('dentist');
  const [running, setRunning] = useState(false);
  const [batch, setBatch] = useState<ProspectDiscoveryBatch | null>(null);
  const [decisions, setDecisions] = useState<Record<string, 'APPROVED' | 'REJECTED'>>({});

  const handleRunDiscovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!city.trim() || !category.trim()) return;
    setRunning(true);
    try {
      const res = await onDiscoverProspects({
        city: city.trim(),
        category: category.trim(),
      });
      if (res) {
        setBatch(res);
        setDecisions({});
        onNotice(
          `Raghav found ${res.items.length} ${res.report.category} prospects in ${res.report.city}; Kavya scored all listings (0–100 Fit).`,
        );
      }
    } finally {
      setRunning(false);
    }
  };

  const handleApproveProspect = async (item: AuditedProspectItem, key: string) => {
    const email =
      item.audit.publicEmail ||
      item.prospect.email ||
      `hello@${item.prospect.name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'prospect'}.in`;

    const res = await onDiscoverAgencyDeal({
      niche: `${category.trim()} (${city.trim()})`,
      clientName: item.prospect.name,
      contactName: `${item.prospect.name} Owner`,
      contactEmail: email,
      contactPhone: item.audit.publicPhone || item.prospect.phone || undefined,
      observation: `Discovered via Raghav Map Finder in ${city.trim()} (Kavya Fit Score ${item.audit.fitScore}/100).`,
      painPoint: item.audit.painPointHook,
      amountInr: 18000,
    });

    if (res) {
      setDecisions((prev) => ({ ...prev, [key]: 'APPROVED' }));
      onNotice(
        `Approved "${item.prospect.name}" → Agency Deal ${res.deal.dealId} queued for Meera outreach & 1-Click Owner approval.`,
      );
    }
  };

  const handleRejectProspect = async (item: AuditedProspectItem, key: string) => {
    await onAddLead({
      companyName: item.prospect.name,
      contactName: `${item.prospect.name} Owner`,
      notes: `Rejected by Owner from Prospect Finder (${city.trim()} / ${category.trim()}). Marked opted-out.`,
      score: item.audit.fitScore,
      consentGranted: false,
      optedOut: true,
    });
    setDecisions((prev) => ({ ...prev, [key]: 'REJECTED' }));
    onNotice(
      `Rejected "${item.prospect.name}" and added to permanent opt-out suppression list.`,
    );
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleRunDiscovery}
        className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-3.5 sm:grid-cols-12"
      >
        <div className="sm:col-span-5">
          <label
            htmlFor="prospect-city"
            className="block text-[11px] font-medium text-slate-400"
          >
            City / Area
          </label>
          <input
            id="prospect-city"
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Pimpri-Chinchwad, Pune"
            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-4">
          <label
            htmlFor="prospect-category"
            className="block text-[11px] font-medium text-slate-400"
          >
            Business Category
          </label>
          <input
            id="prospect-category"
            type="text"
            required
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="e.g. dentist, gym, clinic"
            className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="flex items-end sm:col-span-3">
          <button
            type="submit"
            disabled={busy || running || emergencyStopped}
            data-testid="run-prospect-discovery-btn"
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{running ? 'Auditing...' : 'Run Discovery'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:col-span-12">
          <span className="text-[11px] text-slate-500">Quick fill:</span>
          {QUICK_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                category.toLowerCase() === cat
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800 bg-[#0F1624] text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </form>

      {batch && (
        <div className="space-y-3" data-testid="prospect-results-list">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-mono">
              {batch.items.length} audited · source:{' '}
              {batch.usedSandboxFallback
                ? 'offline-sandbox-preview'
                : batch.report.sourceUsed}{' '}
              · skipped dupes: {batch.report.skippedDuplicates} · opt-out:{' '}
              {batch.report.skippedOptOut}
            </span>
            {batch.usedSandboxFallback && (
              <span className="text-[11px] text-amber-300">
                Live OSM unreachable in browser sandbox — showing deterministic preview
              </span>
            )}
          </div>

          {batch.items.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 text-xs text-slate-400">
              No new prospects found for &ldquo;{batch.report.category}&rdquo; in{' '}
              &ldquo;{batch.report.city}&rdquo;. Try another nearby locality or category.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {batch.items.map((item, idx) => {
                const key = `${item.prospect.name}-${idx}`;
                const decision = decisions[key];
                const score = item.audit.fitScore;
                const scoreTone =
                  score >= 80
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : score >= 70
                      ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                      : 'border-slate-700 bg-slate-800/60 text-slate-300';

                const waMessage = `Hi ${item.prospect.name} team — noticed while checking local ${item.prospect.category} listings in ${batch.report.city}: ${item.audit.painPointHook} Happy to share a 2-min mobile preview tailored for your business if helpful.`;
                const waPhone = item.audit.publicPhone || item.prospect.phone;
                const waUrl = buildWaMeLink(waPhone, waMessage);

                return (
                  <article
                    key={key}
                    data-testid="prospect-card"
                    className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#090D16] p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-slate-100">
                            {item.prospect.name}
                          </h3>
                          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                            <MapPin className="h-3 w-3 shrink-0 text-slate-500" />
                            <span className="truncate">{item.prospect.address}</span>
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${scoreTone}`}
                        >
                          Fit {score}/100
                        </span>
                      </div>

                      <div className="mt-2.5 rounded-md border border-slate-800/80 bg-[#0F1624] p-2.5 text-xs text-slate-300">
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                          <Sparkles className="h-3 w-3 shrink-0" />
                          <span>Kavya Pain-Point Hook</span>
                        </div>
                        <p className="mt-1 leading-relaxed">{item.audit.painPointHook}</p>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-500">
                          <span>Site: {item.audit.hasWebsite ? 'Listed' : 'None'}</span>
                          <span>HTTPS: {item.audit.hasHttps ? 'Yes' : 'No'}</span>
                          <span>Mobile: {item.audit.hasMobileViewport ? 'Yes' : 'No'}</span>
                          <span>Booking CTA: {item.audit.hasWhatsAppOrBookingCta ? 'Yes' : 'No'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
                      <a
                        href={item.prospect.googleMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-700 bg-[#0F1624] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-sky-500/60 hover:text-white whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
                        <span>Google Maps</span>
                      </a>

                      {waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      ) : (
                        <span className="font-mono text-[10px] text-slate-500">
                          No public phone
                        </span>
                      )}

                      <div className="ml-auto flex items-center gap-1.5">
                        {decision === 'APPROVED' ? (
                          <span className="font-mono text-xs font-semibold text-emerald-400">
                            Queued in Deal Desk
                          </span>
                        ) : decision === 'REJECTED' ? (
                          <span className="font-mono text-xs font-semibold text-rose-400">
                            Opted Out
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={busy || emergencyStopped}
                              onClick={() => handleApproveProspect(item, key)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy || emergencyStopped}
                              onClick={() => handleRejectProspect(item, key)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
