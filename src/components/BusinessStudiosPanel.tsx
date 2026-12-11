import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Code2,
  FileSpreadsheet,
  Lock,
  Plus,
  Video,
} from 'lucide-react';
import type {
  AgencyWorkflowReport,
  InvoiceRecord,
  MediaWorkflowReport,
  PersistedCorpState,
} from '../core/types.ts';

export interface BusinessStudiosPanelProps {
  state: PersistedCorpState;
  busy: boolean;
  onRunAgencyWorkflow: (input: {
    companyName: string;
    contactName?: string;
    contactEmail?: string;
    projectDescription?: string;
    amountInr?: number;
    consentGranted?: boolean;
  }) => Promise<AgencyWorkflowReport | null>;
  onCreateInvoiceDraft: (input: {
    leadId: string;
    amountInr: number;
    description: string;
  }) => Promise<InvoiceRecord | null>;
  onRunMediaWorkflow: (input: {
    topic: string;
    campaign?: string;
  }) => Promise<MediaWorkflowReport | null>;
  onGoToObjectives: () => void;
  onNotice?: (message: string) => void;
}

type StudioTab = 'agency' | 'media' | 'indie';

const INVOICE_STATUS_COLOR: Record<string, string> = {
  DRAFT: 'text-amber-400',
  OWNER_APPROVED: 'text-emerald-400',
  SENT: 'text-sky-400',
  PAID: 'text-emerald-300',
  CANCELLED: 'text-rose-400',
};

export const BusinessStudiosPanel: React.FC<BusinessStudiosPanelProps> = ({
  state,
  busy,
  onRunAgencyWorkflow,
  onCreateInvoiceDraft,
  onRunMediaWorkflow,
  onGoToObjectives,
  onNotice,
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>('agency');

  // Agency workflow form
  const [agencyCompany, setAgencyCompany] = useState('');
  const [agencyContact, setAgencyContact] = useState('');
  const [agencyDesc, setAgencyDesc] = useState('');
  const [agencyAmount, setAgencyAmount] = useState('45000');
  const [agencyConsent, setAgencyConsent] = useState(true);

  // Standalone invoice form (for existing leads)
  const [invoiceLeadId, setInvoiceLeadId] = useState('');
  const [invoiceAmount, setInvoiceAmount] = useState('25000');
  const [invoiceDesc, setInvoiceDesc] = useState('');

  // Digital media / YouTube form
  const [mediaTopic, setMediaTopic] = useState('');

  const invoices = state.invoices ?? [];
  const totalInvoicedInr = invoices.reduce((sum, inv) => sum + inv.amountInr, 0);
  const youtubeDrafts = state.contentCalendar.filter(
    (item) => item.channel === 'youtube',
  );
  const verifiedTasks = state.tasks.filter(
    (t) => t.status === 'VERIFIED' || t.status === 'COMPLETED',
  ).length;
  const researchBriefs = state.memoryEntries.filter(
    (m) => m.namespace === 'research' || m.tags.includes('research'),
  ).length;

  const handleAgencySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agencyCompany.trim()) return;
    const report = await onRunAgencyWorkflow({
      companyName: agencyCompany.trim(),
      contactName: agencyContact.trim() || undefined,
      projectDescription: agencyDesc.trim() || undefined,
      amountInr: Number(agencyAmount) > 0 ? Number(agencyAmount) : undefined,
      consentGranted: agencyConsent,
    });
    if (report) {
      onNotice?.(
        `Agency workflow completed for "${report.lead.companyName}" (${report.lead.leadId})${
          report.invoice
            ? ` with invoice draft ${report.invoice.invoiceId} (₹${report.invoice.amountInr.toLocaleString('en-IN')}).`
            : '.'
        }`,
      );
      setAgencyCompany('');
      setAgencyContact('');
      setAgencyDesc('');
    }
  };

  const handleInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetLeadId = invoiceLeadId || state.crmLeads[0]?.leadId || '';
    if (!targetLeadId || !invoiceDesc.trim()) return;
    const amt = Math.round(Number(invoiceAmount) || 0);
    if (amt <= 0) return;
    const invoice = await onCreateInvoiceDraft({
      leadId: targetLeadId,
      amountInr: amt,
      description: invoiceDesc.trim(),
    });
    if (invoice) {
      onNotice?.(
        `Prepared invoice draft ${invoice.invoiceId} for ${invoice.clientName} (₹${invoice.amountInr.toLocaleString('en-IN')}). Bank/UPI transfers remain hard-locked at ₹0.`,
      );
      setInvoiceDesc('');
    }
  };

  const handleMediaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaTopic.trim()) return;
    const report = await onRunMediaWorkflow({
      topic: mediaTopic.trim(),
    });
    if (report) {
      onNotice?.(
        `Planned private YouTube draft "${report.youtubeMetadata.title}" (${report.contentItem.itemId}) with ${report.seoTags.length} SEO keywords.`,
      );
      setMediaTopic('');
    }
  };

  return (
    <section
      aria-label="Business Studios"
      className="rounded-xl border border-slate-800 bg-[#0F1624] p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Business Studios
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Unified Freelance Agency, Digital Media / YouTube, and Indie Tech
            Studio operations backed 100% by local SQLite state.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Select business model studio"
          className="flex w-full flex-wrap gap-1 rounded-lg border border-slate-800 bg-[#090D16] p-1 sm:inline-flex sm:w-auto sm:flex-nowrap"
        >
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'agency'}
            onClick={() => setStudioTab('agency')}
            className={`min-h-[36px] flex-1 rounded-md px-2.5 text-xs font-medium whitespace-nowrap sm:flex-none sm:px-3 ${
              studioTab === 'agency'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Agency ({invoices.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'media'}
            onClick={() => setStudioTab('media')}
            className={`min-h-[36px] flex-1 rounded-md px-2.5 text-xs font-medium whitespace-nowrap sm:flex-none sm:px-3 ${
              studioTab === 'media'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Media / YT ({youtubeDrafts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={studioTab === 'indie'}
            onClick={() => setStudioTab('indie')}
            className={`min-h-[36px] flex-1 rounded-md px-2.5 text-xs font-medium whitespace-nowrap sm:flex-none sm:px-3 ${
              studioTab === 'indie'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Indie Studio
          </button>
        </div>
      </div>

      {/* Studio 1: Freelance Agency & Invoices */}
      {studioTab === 'agency' && (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-4 py-2.5 text-xs">
            <span className="flex items-center gap-2 text-emerald-300">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>
                FINANCIAL_TX ₹0 Spend Lock active — CorpOS drafts and tracks
                invoices only; bank/UPI execution is permanently disabled.
              </span>
            </span>
            <span className="font-mono tabular-nums text-slate-300">
              Total Drafted: ₹{totalInvoicedInr.toLocaleString('en-IN')}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Run Agency Lead + Proposal + Invoice Workflow */}
            <form
              onSubmit={handleAgencySubmit}
              className="space-y-3 rounded-lg border border-slate-800 bg-[#090D16] p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-100">
                  Client Intake → Proposal → Invoice Draft
                </h3>
                <span className="font-mono text-[11px] text-slate-500">
                  agency lead
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="agency-company"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Client Company
                  </label>
                  <input
                    id="agency-company"
                    type="text"
                    required
                    value={agencyCompany}
                    onChange={(e) => setAgencyCompany(e.target.value)}
                    placeholder="e.g. Vertex Cloud Labs"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="agency-contact"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Contact Person
                  </label>
                  <input
                    id="agency-contact"
                    type="text"
                    value={agencyContact}
                    onChange={(e) => setAgencyContact(e.target.value)}
                    placeholder="e.g. Rohan Deshmukh"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="agency-desc"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Scope / Deliverable
                  </label>
                  <input
                    id="agency-desc"
                    type="text"
                    value={agencyDesc}
                    onChange={(e) => setAgencyDesc(e.target.value)}
                    placeholder="Zero-cost Termux & Cloudflare Edge rollout"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="agency-amount"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Estimate (₹ INR)
                  </label>
                  <input
                    id="agency-amount"
                    type="number"
                    min={0}
                    step={500}
                    value={agencyAmount}
                    onChange={(e) => setAgencyAmount(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 font-mono text-xs tabular-nums text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={agencyConsent}
                    onChange={(e) => setAgencyConsent(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-[#0F1624] accent-sky-500"
                  />
                  <span>Explicit outreach consent granted</span>
                </label>
                <button
                  type="submit"
                  disabled={busy || state.company.emergencyStopped}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Run Agency Workflow</span>
                </button>
              </div>
            </form>

            {/* Quick Invoice Draft for Existing Lead */}
            <form
              onSubmit={handleInvoiceSubmit}
              className="flex flex-col justify-between space-y-3 rounded-lg border border-slate-800 bg-[#090D16] p-4"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-sky-400" />
                    <span>Draft Invoice for Existing Lead</span>
                  </h3>
                  <span className="font-mono text-[11px] text-slate-500">
                    agency invoice
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="inv-lead"
                      className="block text-[11px] font-medium text-slate-400"
                    >
                      CRM Lead
                    </label>
                    <select
                      id="inv-lead"
                      value={invoiceLeadId || state.crmLeads[0]?.leadId || ''}
                      onChange={(e) => setInvoiceLeadId(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                    >
                      {state.crmLeads.map((lead) => (
                        <option key={lead.leadId} value={lead.leadId}>
                          {lead.companyName} ({lead.leadId})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="inv-amount"
                      className="block text-[11px] font-medium text-slate-400"
                    >
                      Amount (₹ INR)
                    </label>
                    <input
                      id="inv-amount"
                      type="number"
                      min={1}
                      required
                      value={invoiceAmount}
                      onChange={(e) => setInvoiceAmount(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 font-mono text-xs tabular-nums text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="inv-desc"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Line Item Description
                  </label>
                  <input
                    id="inv-desc"
                    type="text"
                    required
                    value={invoiceDesc}
                    onChange={(e) => setInvoiceDesc(e.target.value)}
                    placeholder="e.g. Phase 1 Architecture Audit & Automation Sprint"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={
                    busy ||
                    state.company.emergencyStopped ||
                    state.crmLeads.length === 0
                  }
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Invoice Draft</span>
                </button>
              </div>
            </form>
          </div>

          {/* Invoices Table */}
          <div className="overflow-x-auto">
            {invoices.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
                No invoice drafts yet. Run an Agency Workflow or draft an
                invoice above — stored in SQLite STRICT table{' '}
                <span className="font-mono text-slate-300">invoices</span>.
              </div>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-4 font-medium">Invoice ID</th>
                    <th className="py-2 pr-4 font-medium">Client</th>
                    <th className="py-2 pr-4 font-medium">Deliverable</th>
                    <th className="py-2 pr-4 text-right font-medium">Amount</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Due Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {invoices.map((inv) => (
                    <tr key={inv.invoiceId} className="hover:bg-slate-800/30">
                      <td className="py-3 pr-4 font-mono text-slate-300">
                        {inv.invoiceId}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-100">
                          {inv.clientName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {inv.leadId}
                        </div>
                      </td>
                      <td className="max-w-xs py-3 pr-4 text-slate-300">
                        <span className="line-clamp-1">
                          {inv.lineItems[0]?.description ?? 'Services'}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono font-semibold tabular-nums text-slate-100">
                        ₹{inv.amountInr.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`font-mono font-medium ${
                            INVOICE_STATUS_COLOR[inv.status] ?? 'text-slate-300'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums text-slate-400">
                        {inv.dueDate}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Studio 2: Digital Media / YouTube Studio */}
      {studioTab === 'media' && (
        <div className="mt-5 space-y-5">
          <form
            onSubmit={handleMediaSubmit}
            className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <label
                htmlFor="media-topic"
                className="block text-[11px] font-medium text-slate-400"
              >
                YouTube Video Topic (generates private-only script, SEO tags &
                thumbnail brief)
              </label>
              <input
                id="media-topic"
                type="text"
                required
                value={mediaTopic}
                onChange={(e) => setMediaTopic(e.target.value)}
                placeholder="e.g. Zero-Cost Autonomous AI Agents on Android Termux"
                className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy || state.company.emergencyStopped}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
            >
              <Video className="h-3.5 w-3.5" />
              <span>Plan Private Draft</span>
            </button>
          </form>

          {youtubeDrafts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 bg-[#090D16] px-4 py-6 text-center text-xs text-slate-400">
              No YouTube video drafts queued yet. Plan a topic above — all
              drafts enforce <span className="font-mono text-emerald-400">privacyStatus: private</span>{' '}
              and the 10,000 units/day YouTube Data API v3 quota guard.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {youtubeDrafts.map((item) => (
                <article
                  key={item.itemId}
                  className="rounded-lg border border-slate-800 bg-[#090D16] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      {item.title}
                    </h3>
                    <span className="shrink-0 font-mono text-[11px] text-emerald-400">
                      private · {item.status}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500">
                    {item.campaign} · {item.itemId}
                  </div>
                  <p className="mt-2.5 line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-slate-300">
                    {item.draftBody}
                  </p>
                  <div className="mt-3 border-t border-slate-800/80 pt-2 font-mono text-[11px] text-slate-500">
                    SEO Tags: {item.seoKeywords}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Studio 3: Indie Tech Studio */}
      {studioTab === 'indie' && (
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Verified Engineering Tasks</span>
              <Code2 className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
              {verifiedTasks} / {state.tasks.length}
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              Independent verifier enforces zero self-approval across{' '}
              <span className="font-mono text-slate-300">corpos/auto-*</span>{' '}
              branches.
            </p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Cited Research Briefs</span>
              <span className="font-mono text-emerald-400">Zero-Cost</span>
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-100">
              {researchBriefs}
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              DuckDuckGo, Hacker News, RSS, and optional Tavily briefs stored in
              memory.
            </p>
          </div>

          <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div>
              <div className="text-xs font-semibold text-slate-100">
                Engineering & PR Pipeline
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                Inspect live GitHub issues, CI runs, sandboxed code-runner PR
                drafts, and cited research inside Objectives & Tasks.
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToObjectives}
              className="mt-4 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
            >
              <span>Open Objectives & Engineering</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
