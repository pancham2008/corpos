import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  Compass,
  FileText,
  Plus,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  AgencyActionResult,
  AgencyWorkflowReport,
  CompanyBrainCategory,
  CompanyBrainEntry,
  InvoiceRecord,
  MediaWorkflowReport,
  PersistedCorpState,
} from '../core/types.ts';
import type { DiscoverAgencyLeadInput } from '../business/agencyPipeline.ts';
import { BusinessStudiosPanel } from './BusinessStudiosPanel.tsx';
import { CollapsibleSection, QuickJumpBar } from './CollapsibleSection.tsx';
import { CompanyBrainPanel } from './CompanyBrainPanel.tsx';
import {
  ProspectFinderPanel,
  type ProspectDiscoveryBatch,
} from './ProspectFinderPanel.tsx';

interface GrowthCrmViewProps {
  state: PersistedCorpState;
  busy: boolean;
  onAddLead: (input: {
    companyName: string;
    contactName?: string;
    notes?: string;
    score?: number;
    consentGranted?: boolean;
    optedOut?: boolean;
  }) => Promise<void>;
  onRequestLeadApproval: (leadId: string) => Promise<string | null>;
  onAddContentDraft: (input: {
    campaign: string;
    title: string;
    channel?: string;
    seoKeywords?: string[];
  }) => Promise<void>;
  onRequestContentApproval: (itemId: string) => Promise<string | null>;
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
  onDiscoverProspects: (input: {
    city: string;
    category: string;
  }) => Promise<ProspectDiscoveryBatch | null>;
  onSaveBrainEntry: (input: {
    id?: string;
    category: CompanyBrainCategory;
    title: string;
    content: string;
  }) => Promise<CompanyBrainEntry | null>;
  onDiscoverAgencyDeal: (
    input: DiscoverAgencyLeadInput,
  ) => Promise<AgencyActionResult | null>;
  onGoToApprovals: () => void;
  onGoToObjectives: () => void;
}

const LEAD_STAGE_COLOR: Record<string, string> = {
  NEW: 'text-slate-400',
  QUALIFIED: 'text-sky-400',
  PROPOSAL_DRAFT: 'text-amber-400',
  OWNER_APPROVED: 'text-emerald-400',
  CLOSED: 'text-slate-300',
};

const CONTENT_STATUS_COLOR: Record<string, string> = {
  DRAFT: 'text-slate-300',
  QA_REVIEW: 'text-amber-400',
  OWNER_APPROVED: 'text-emerald-400',
  PUBLISHED: 'text-sky-400',
};

export const GrowthCrmView: React.FC<GrowthCrmViewProps> = ({
  state,
  busy,
  onAddLead,
  onRequestLeadApproval,
  onAddContentDraft,
  onRequestContentApproval,
  onRunAgencyWorkflow,
  onCreateInvoiceDraft,
  onRunMediaWorkflow,
  onDiscoverProspects,
  onSaveBrainEntry,
  onDiscoverAgencyDeal,
  onGoToApprovals,
  onGoToObjectives,
}) => {
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [leadNotes, setLeadNotes] = useState('');
  const [leadScore, setLeadScore] = useState('80');
  const [leadConsent, setLeadConsent] = useState(false);

  const [campaign, setCampaign] = useState('');
  const [contentTitle, setContentTitle] = useState('');
  const [channel, setChannel] = useState('blog');
  const [keywords, setKeywords] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [activeJump, setActiveJump] = useState<string>('growth-prospects');
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    'growth-prospects': true,
    'growth-brain': true,
    'growth-studios': false,
    'growth-crm': false,
    'growth-content': false,
  });

  const handleJump = (sectionId: string) => {
    setActiveJump(sectionId);
    if (sectionId in openSections && !openSections[sectionId]) {
      setOpenSections((prev) => ({ ...prev, [sectionId]: true }));
    }
    requestAnimationFrame(() => {
      document
        .getElementById(sectionId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const pendingExternalApprovals = state.approvals.filter(
    (a) => a.status === 'PENDING' && a.riskCategory === 'EXTERNAL_COMMS',
  ).length;
  const approvedLeads = state.crmLeads.filter(
    (l) => l.stage === 'OWNER_APPROVED',
  ).length;
  const approvedContent = state.contentCalendar.filter(
    (c) => c.status === 'OWNER_APPROVED' || c.status === 'PUBLISHED',
  ).length;

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) return;
    await onAddLead({
      companyName: companyName.trim(),
      contactName: contactName.trim() || undefined,
      notes: leadNotes.trim() || undefined,
      score: Number(leadScore) || 75,
      consentGranted: leadConsent,
    });
    setNotice(
      `Added "${companyName.trim()}" to Local CRM Pipeline. External outreach requires explicit consent and owner approval.`,
    );
    setCompanyName('');
    setContactName('');
    setLeadNotes('');
    setLeadConsent(false);
  };

  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaign.trim() || !contentTitle.trim()) return;
    const seoKeywords = keywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    await onAddContentDraft({
      campaign: campaign.trim(),
      title: contentTitle.trim(),
      channel,
      seoKeywords: seoKeywords.length > 0 ? seoKeywords : undefined,
    });
    setNotice(
      `Drafted "${contentTitle.trim()}" in Marketing Content Calendar. Publishing requires owner approval.`,
    );
    setCampaign('');
    setContentTitle('');
    setKeywords('');
  };

  const handleGateLead = async (leadId: string, name: string) => {
    const ticketId = await onRequestLeadApproval(leadId);
    if (ticketId) {
      setNotice(
        `ASI09 EXTERNAL_COMMS ticket ${ticketId} queued for "${name}" outreach. Inspect & approve in Approval Center.`,
      );
    }
  };

  const handleGateContent = async (itemId: string, title: string) => {
    const ticketId = await onRequestContentApproval(itemId);
    if (ticketId) {
      setNotice(
        `ASI09 EXTERNAL_COMMS ticket ${ticketId} queued to publish "${title}". Inspect & approve in Approval Center.`,
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Sticky Quick-Jump Bar */}
      <QuickJumpBar
        ariaLabel="Growth and CRM section quick jump"
        activeId={activeJump}
        onSelect={handleJump}
        items={[
          { id: 'growth-prospects', label: 'Prospect Finder' },
          {
            id: 'growth-brain',
            label: 'Company Brain',
            count: (state.companyBrain || []).length,
          },
          { id: 'growth-studios', label: 'Studios' },
          { id: 'growth-crm', label: 'CRM Leads', count: state.crmLeads.length },
          {
            id: 'growth-content',
            label: 'Content',
            count: state.contentCalendar.length,
          },
        ]}
      />

      {/* KPI Summary Strip */}
      <section aria-label="Growth and CRM Summary">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Local CRM Pipeline</span>
              <span className="font-mono text-sky-400">sales-director</span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {state.crmLeads.length}
              </span>
              <span className="text-xs text-slate-400">
                {state.crmLeads.length === 1 ? 'lead' : 'leads'} ({approvedLeads}{' '}
                approved)
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Content Calendar</span>
              <span className="font-mono text-sky-400">mkt-content</span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {state.contentCalendar.length}
              </span>
              <span className="text-xs text-slate-400">
                {state.contentCalendar.length === 1 ? 'draft' : 'drafts'} (
                {approvedContent} approved)
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
              <span>External Comms Gate</span>
              <span
                className={`shrink-0 whitespace-nowrap font-mono ${
                  pendingExternalApprovals > 0
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              >
                {pendingExternalApprovals > 0 ? 'Pending' : 'Clear'}
              </span>
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {pendingExternalApprovals}
              </span>
              <button
                type="button"
                onClick={onGoToApprovals}
                className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                <span>Approval Center</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>ASI09 Enforcement</span>
              <span className="font-mono text-emerald-400">Strict</span>
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs leading-relaxed text-slate-300">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Zero emails or posts leave local SQLite without explicit owner
                sign-off.
              </span>
            </div>
          </div>
        </div>
      </section>

      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-xs text-sky-200"
        >
          <span>{notice}</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onGoToApprovals}
              className="font-semibold text-sky-300 hover:text-white whitespace-nowrap"
            >
              Open Approvals
            </button>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-slate-400 hover:text-slate-200"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Part 3A: Map & Demand Prospect Finder Card (Raghav + Kavya) */}
      <CollapsibleSection
        id="growth-prospects"
        testId="prospect-finder-section"
        title="Map & Demand Prospect Finder"
        subtitle="Raghav discovers local ₹0 OSM listings; Kavya scores 0–100 Fit & pain-point hooks."
        summaryText="Raghav · Kavya · wa.me"
        icon={<Compass className="h-4 w-4 text-sky-400" />}
        open={openSections['growth-prospects']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'growth-prospects': v }))
        }
      >
        <ProspectFinderPanel
          busy={busy}
          emergencyStopped={state.company.emergencyStopped}
          onDiscoverProspects={onDiscoverProspects}
          onDiscoverAgencyDeal={onDiscoverAgencyDeal}
          onAddLead={onAddLead}
          onNotice={setNotice}
        />
      </CollapsibleSection>

      {/* Part 3A: Company Brain Editor Card (Harsh CDO) */}
      <CollapsibleSection
        id="growth-brain"
        testId="company-brain-section"
        title="Company Brain (Services, Pricing & Tone)"
        subtitle="Single source of truth synced into Meera, Kabir, Rohan & Nikhil workflows."
        summaryText={`${(state.companyBrain || []).length} entries`}
        icon={<BookOpen className="h-4 w-4 text-emerald-400" />}
        open={openSections['growth-brain']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'growth-brain': v }))
        }
      >
        <CompanyBrainPanel
          entries={state.companyBrain || []}
          busy={busy}
          emergencyStopped={state.company.emergencyStopped}
          onSaveEntry={onSaveBrainEntry}
          onNotice={setNotice}
        />
      </CollapsibleSection>

      {/* Business Studios: Agency / Indie / Media */}
      <CollapsibleSection
        id="growth-studios"
        title="Business Studios (Agency · Indie · Media)"
        subtitle="Run deterministic Agency quotes, INR invoice drafts, and Media plans."
        summaryText={`${state.invoices.length} invoices`}
        icon={<Building2 className="h-4 w-4 text-sky-400" />}
        open={openSections['growth-studios']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'growth-studios': v }))
        }
      >
        <BusinessStudiosPanel
          state={state}
          busy={busy}
          onRunAgencyWorkflow={onRunAgencyWorkflow}
          onCreateInvoiceDraft={onCreateInvoiceDraft}
          onRunMediaWorkflow={onRunMediaWorkflow}
          onGoToObjectives={onGoToObjectives}
          onNotice={setNotice}
        />
      </CollapsibleSection>

      {/* Local CRM Pipeline (Sales Department) */}
      <CollapsibleSection
        id="growth-crm"
        title="Local CRM Pipeline"
        subtitle="Table: crm_leads · Owner-gated EXTERNAL_COMMS with consent enforcement."
        summaryText={`${state.crmLeads.length} leads · ${approvedLeads} approved`}
        icon={<Briefcase className="h-4 w-4 text-sky-400" />}
        open={openSections['growth-crm']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'growth-crm': v }))
        }
      >

        <form
          onSubmit={handleCreateLead}
          className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-4 sm:grid-cols-12"
        >
          <div className="sm:col-span-3">
            <label
              htmlFor="crm-company"
              className="block text-[11px] font-medium text-slate-400"
            >
              Company Name
            </label>
            <input
              id="crm-company"
              type="text"
              required
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Acme Robotics"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <label
              htmlFor="crm-contact"
              className="block text-[11px] font-medium text-slate-400"
            >
              Contact Name
            </label>
            <input
              id="crm-contact"
              type="text"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="e.g. Meera Patel"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <label
              htmlFor="crm-notes"
              className="block text-[11px] font-medium text-slate-400"
            >
              Qualification Notes
            </label>
            <input
              id="crm-notes"
              type="text"
              value={leadNotes}
              onChange={(e) => setLeadNotes(e.target.value)}
              placeholder="Zero-cost local-first deployment inquiry"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-1">
            <label
              htmlFor="crm-score"
              className="block text-[11px] font-medium text-slate-400"
            >
              Score
            </label>
            <input
              id="crm-score"
              type="number"
              min={0}
              max={100}
              value={leadScore}
              onChange={(e) => setLeadScore(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-2 font-mono text-xs tabular-nums text-slate-100 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={busy || state.company.emergencyStopped}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Lead</span>
            </button>
          </div>
          <div className="sm:col-span-12">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={leadConsent}
                onChange={(e) => setLeadConsent(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-[#0F1624] accent-sky-500"
              />
              <span>
                Explicit outreach consent granted (unconsented or opted-out
                contacts are hard-blocked by Gmail DLP gate)
              </span>
            </label>
          </div>
        </form>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Company / Contact</th>
                <th className="py-2.5 pr-4 font-medium">Stage</th>
                <th className="py-2.5 pr-4 font-medium">Consent</th>
                <th className="py-2.5 pr-4 text-right font-medium">Score</th>
                <th className="py-2.5 pr-4 font-medium">Draft Outreach</th>
                <th className="py-2.5 text-right font-medium">ASI09 Gate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {state.crmLeads.map((lead) => {
                const pendingTicket = lead.approvalId
                  ? state.approvals.find(
                      (a) => a.id === lead.approvalId && a.status === 'PENDING',
                    )
                  : undefined;
                return (
                  <tr key={lead.leadId} className="hover:bg-slate-800/30">
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-slate-100">
                        {lead.companyName}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {lead.contactName} ·{' '}
                        <span className="font-mono text-slate-500">
                          {lead.leadId}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 pr-4">
                      <span
                        className={`font-mono font-medium ${
                          LEAD_STAGE_COLOR[lead.stage] ?? 'text-slate-300'
                        }`}
                      >
                        {lead.stage}
                      </span>
                    </td>
                    <td className="py-3.5 pr-4 whitespace-nowrap font-mono text-[11px]">
                      {lead.optedOut ? (
                        <span className="text-rose-400">Opted Out</span>
                      ) : lead.consentGranted ? (
                        <span className="text-emerald-400">Consent Granted</span>
                      ) : (
                        <span className="text-amber-400">No Consent</span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono tabular-nums text-slate-200">
                      {lead.score}/100
                    </td>
                    <td className="max-w-sm py-3.5 pr-4 text-slate-300">
                      <p className="line-clamp-2 leading-relaxed">
                        {lead.draftOutreach}
                      </p>
                    </td>
                    <td className="py-3.5 text-right">
                      {lead.stage === 'OWNER_APPROVED' ? (
                        <span className="font-mono text-xs text-emerald-400">
                          Owner Approved
                        </span>
                      ) : pendingTicket ? (
                        <button
                          type="button"
                          onClick={onGoToApprovals}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                        >
                          <span>Review Ticket</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy || state.company.emergencyStopped}
                          onClick={() =>
                            handleGateLead(lead.leadId, lead.companyName)
                          }
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Request Outreach Approval</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      {/* Marketing Content Calendar */}
      <CollapsibleSection
        id="growth-content"
        title="Marketing Content Calendar"
        subtitle="Table: content_calendar · SEO & Copywriter drafts gated before publishing."
        summaryText={`${state.contentCalendar.length} drafts · ${approvedContent} approved`}
        icon={<FileText className="h-4 w-4 text-sky-400" />}
        open={openSections['growth-content']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'growth-content': v }))
        }
      >

        <form
          onSubmit={handleCreateDraft}
          className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-4 sm:grid-cols-12"
        >
          <div className="sm:col-span-3">
            <label
              htmlFor="mkt-campaign"
              className="block text-[11px] font-medium text-slate-400"
            >
              Campaign
            </label>
            <input
              id="mkt-campaign"
              type="text"
              required
              value={campaign}
              onChange={(e) => setCampaign(e.target.value)}
              placeholder="e.g. Q4 Open Source Launch"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-4">
            <label
              htmlFor="mkt-title"
              className="block text-[11px] font-medium text-slate-400"
            >
              Draft Title
            </label>
            <input
              id="mkt-title"
              type="text"
              required
              value={contentTitle}
              onChange={(e) => setContentTitle(e.target.value)}
              placeholder="Zero-Cost Autonomous Operations on Termux"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-1">
            <label
              htmlFor="mkt-channel"
              className="block text-[11px] font-medium text-slate-400"
            >
              Channel
            </label>
            <select
              id="mkt-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-2 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option value="blog">blog</option>
              <option value="github-release">release</option>
              <option value="newsletter">email</option>
              <option value="social">social</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label
              htmlFor="mkt-keywords"
              className="block text-[11px] font-medium text-slate-400"
            >
              SEO Keywords
            </label>
            <input
              id="mkt-keywords"
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="sqlite, termux, zero-cost"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#0F1624] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={busy || state.company.emergencyStopped}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Draft</span>
            </button>
          </div>
        </form>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {state.contentCalendar.map((item) => {
            const pendingTicket = item.approvalId
              ? state.approvals.find(
                  (a) => a.id === item.approvalId && a.status === 'PENDING',
                )
              : undefined;
            return (
              <article
                key={item.itemId}
                className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#090D16] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      {item.title}
                    </h3>
                    <span
                      className={`shrink-0 font-mono text-xs font-medium ${
                        CONTENT_STATUS_COLOR[item.status] ?? 'text-slate-300'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">
                    {item.campaign} · {item.channel} · {item.itemId}
                  </div>
                  <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-slate-300">
                    {item.draftBody}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                  <span className="font-mono text-[11px] text-slate-500">
                    SEO: {item.seoKeywords}
                  </span>
                  {item.status === 'OWNER_APPROVED' ||
                  item.status === 'PUBLISHED' ? (
                    <span className="font-mono text-xs text-emerald-400">
                      Owner Approved
                    </span>
                  ) : pendingTicket ? (
                    <button
                      type="button"
                      onClick={onGoToApprovals}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                    >
                      <span>Review Ticket</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || state.company.emergencyStopped}
                      onClick={() =>
                        handleGateContent(item.itemId, item.title)
                      }
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Request Publish Approval</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </CollapsibleSection>
    </div>
  );
};
