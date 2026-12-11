import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Database,
  ScanSearch,
  Search,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';
import type { PolicyRulePatch } from '../core/policyEngine.ts';
import type {
  AuditChainVerification,
  OwaspControlStatus,
  PersistedCorpState,
  PolicyActionCategory,
  SecretScanResult,
} from '../core/types.ts';
import { PoliciesDlqPanel } from './PoliciesDlqPanel.tsx';

interface SecurityAuditViewProps {
  state: PersistedCorpState;
  chainStatus: AuditChainVerification;
  owaspMatrix: OwaspControlStatus[];
  tamperSimulated: boolean;
  busy: boolean;
  isSandbox: boolean;
  onVerifyChain: () => Promise<AuditChainVerification | null>;
  onSimulateTamperToggle: () => Promise<void>;
  onRunSecretScanner: (payload: string) => SecretScanResult;
  onUpdatePolicyRule: (
    category: PolicyActionCategory,
    patch: PolicyRulePatch,
  ) => Promise<void>;
  onRetryDlqItem: (dlqId: string) => Promise<void>;
  onDiscardDlqItem: (dlqId: string, reason?: string) => Promise<void>;
  onSimulateDlqFailure: () => Promise<void>;
}

const SAMPLE_LEAK_PAYLOAD =
  'Deploy config: GEMINI_API_KEY=AIzaSyB9xK4mN2pQ8rT1vW6yZ0aBcDeFgHiJkLmN and GITHUB_TOKEN=ghp_1234567890abcdef1234567890abcdef';

export const SecurityAuditView: React.FC<SecurityAuditViewProps> = ({
  state,
  chainStatus,
  owaspMatrix,
  tamperSimulated,
  busy,
  isSandbox,
  onVerifyChain,
  onSimulateTamperToggle,
  onRunSecretScanner,
  onUpdatePolicyRule,
  onRetryDlqItem,
  onDiscardDlqItem,
  onSimulateDlqFailure,
}) => {
  const [subTab, setSubTab] = useState<'owasp' | 'policies'>('owasp');
  const [dlpInput, setDlpInput] = useState(SAMPLE_LEAK_PAYLOAD);
  const [dlpResult, setDlpResult] = useState<SecretScanResult | null>(() =>
    onRunSecretScanner(SAMPLE_LEAK_PAYLOAD),
  );
  const [eventFilter, setEventFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [verifiedTimestamp, setVerifiedTimestamp] = useState<string | null>(null);

  const openDlqCount = state.deadLetterQueue.filter(
    (d) => d.status === 'OPEN' || d.status === 'RETRIED',
  ).length;

  const handleVerifyClick = async () => {
    await onVerifyChain();
    setVerifiedTimestamp(new Date().toLocaleTimeString());
  };

  const handleScanClick = (e: React.FormEvent) => {
    e.preventDefault();
    setDlpResult(onRunSecretScanner(dlpInput));
  };

  const eventTypes = useMemo(() => {
    const unique = new Set(state.auditLog.map((e) => e.eventType));
    return ['ALL', ...Array.from(unique)];
  }, [state.auditLog]);

  const filteredAudit = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...state.auditLog]
      .reverse()
      .filter((entry) => {
        if (eventFilter !== 'ALL' && entry.eventType !== eventFilter) {
          return false;
        }
        if (!q) return true;
        return (
          entry.actorId.toLowerCase().includes(q) ||
          entry.eventType.toLowerCase().includes(q) ||
          entry.targetId.toLowerCase().includes(q) ||
          entry.details.toLowerCase().includes(q) ||
          entry.entryHash.toLowerCase().includes(q)
        );
      });
  }, [state.auditLog, eventFilter, searchQuery]);

  return (
    <div className="space-y-8">
      {/* Sub-navigation: OWASP & Audit vs Policies (19) & DLQ */}
      <div
        role="tablist"
        aria-label="Security & Governance Sections"
        className="flex flex-wrap gap-2 border-b border-slate-800 pb-4"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'owasp'}
          onClick={() => setSubTab('owasp')}
          className={`min-h-[40px] rounded-lg border px-4 py-2 text-xs font-semibold whitespace-nowrap ${
            subTab === 'owasp'
              ? 'border-sky-500 bg-sky-500/10 text-sky-300'
              : 'border-slate-800 bg-[#0F1624] text-slate-400 hover:border-slate-700 hover:text-slate-200'
          }`}
        >
          OWASP ASI01–ASI10 &amp; Audit Chain
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'policies'}
          onClick={() => setSubTab('policies')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-4 py-2 text-xs font-semibold whitespace-nowrap ${
            subTab === 'policies'
              ? 'border-sky-500 bg-sky-500/10 text-sky-300'
              : 'border-slate-800 bg-[#0F1624] text-slate-400 hover:border-slate-700 hover:text-slate-200'
          }`}
        >
          <span>Governance Policies ({state.policyRules.length}) &amp; DLQ</span>
          {openDlqCount > 0 && (
            <span className="font-mono text-[11px] font-bold tabular-nums text-amber-400">
              {openDlqCount} open
            </span>
          )}
        </button>
      </div>

      {subTab === 'policies' ? (
        <PoliciesDlqPanel
          state={state}
          busy={busy}
          isSandbox={isSandbox}
          onUpdatePolicyRule={onUpdatePolicyRule}
          onRetryDlqItem={onRetryDlqItem}
          onDiscardDlqItem={onDiscardDlqItem}
          onSimulateDlqFailure={onSimulateDlqFailure}
        />
      ) : (
        <>
          {/* SHA-256 Audit Chain Verifier + Live Pre-Model Secret Scanner */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* SHA-256 Chain Verifier */}
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                SHA-256 Audit Chain Verifier
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Recomputes canonical SHA-256 hashes from genesis to head across
                every audit entry (ASI10).
              </p>
            </div>
            {chainStatus.valid ? (
              <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <ShieldX className="h-5 w-5 shrink-0 text-rose-400" />
            )}
          </div>

          <div
            className={`mt-4 rounded-lg border p-4 text-xs ${
              chainStatus.valid
                ? 'border-emerald-500/30 bg-emerald-950/15'
                : 'border-rose-500/40 bg-rose-950/25'
            }`}
          >
            <div className="flex items-center justify-between font-mono font-semibold">
              <span
                className={
                  chainStatus.valid ? 'text-emerald-300' : 'text-rose-300'
                }
              >
                {chainStatus.valid
                  ? 'CHAIN INTEGRITY VERIFIED'
                  : `TAMPER DETECTED AT SEQ #${chainStatus.brokenAtSeq}`}
              </span>
              <span className="tabular-nums text-slate-400">
                {chainStatus.checkedEntries} rows
              </span>
            </div>
            <div className="mt-2 font-mono text-[11px] text-slate-400">
              Head SHA-256: {chainStatus.headHash.slice(0, 32)}...
            </div>
            {chainStatus.reason && (
              <p className="mt-2 font-mono text-rose-300">{chainStatus.reason}</p>
            )}
            {verifiedTimestamp && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Last verified at {verifiedTimestamp}
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleVerifyClick}
              className="min-h-[42px] rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 whitespace-nowrap"
            >
              Verify SHA-256 Audit Chain
            </button>
            <button
              type="button"
              onClick={onSimulateTamperToggle}
              className={`min-h-[42px] rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap ${
                tamperSimulated
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              {tamperSimulated ? 'Restore Authentic Row' : 'Simulate Row Tamper'}
            </button>
          </div>
        </div>

        {/* Live Pre-Model Secret Scanner Test Box */}
        <form
          onSubmit={handleScanClick}
          className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-7"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Pre-Model &amp; Post-Tool Secret Scanner (DLP Hook)
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Test live detection for AIza, gsk_, sk-, ghp_, AWS keys, PEM
                private keys, and .env secrets before prompts reach any model.
              </p>
            </div>
            <ScanSearch className="h-5 w-5 shrink-0 text-sky-400" />
          </div>

          <label htmlFor="dlp-test-input" className="sr-only">
            Secret Scanner Test Payload
          </label>
          <textarea
            id="dlp-test-input"
            rows={3}
            value={dlpInput}
            onChange={(e) => setDlpInput(e.target.value)}
            placeholder="Paste sample prompt text or credentials to test DLP blocking..."
            className="mt-4 w-full rounded-lg border border-slate-700 bg-[#090D16] p-3 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
          />

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              {dlpResult ? (
                dlpResult.clean ? (
                  <span className="font-mono text-emerald-400">
                    CLEAN — 0 secrets detected (safe to dispatch)
                  </span>
                ) : (
                  <span className="font-mono text-rose-400">
                    BLOCKED — {dlpResult.findings.length} secret pattern(s)
                    intercepted:{' '}
                    {dlpResult.findings.map((f) => f.ruleId).join(', ')}
                  </span>
                )
              ) : null}
            </div>
            <button
              type="submit"
              className="min-h-[40px] rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 whitespace-nowrap"
            >
              Run DLP Scan
            </button>
          </div>

          {dlpResult && !dlpResult.clean && (
            <div className="mt-3 rounded-lg border border-slate-800 bg-[#090D16] p-3">
              <div className="text-[11px] font-medium text-slate-400">
                Redacted Output Preview
              </div>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono text-xs text-amber-200">
                {dlpResult.redactedText}
              </pre>
            </div>
          )}
        </form>
      </section>

      {/* OWASP ASI01-ASI10 Live Control Matrix */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              OWASP Top 10 for Agentic Applications (2026) — ASI01–ASI10 Matrix
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Live telemetry bound directly to runtime enforcement hooks, MCP schema
              hashes, and audit events.
            </p>
          </div>
          <span className="font-mono text-xs text-emerald-400">
            10 / 10 Controls Active
          </span>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Code</th>
                <th className="py-2.5 pr-4 font-medium">Risk Category</th>
                <th className="py-2.5 pr-4 font-medium">Enforced Runtime Control</th>
                <th className="py-2.5 pr-4 font-medium">Live Evidence</th>
                <th className="py-2.5 text-right font-medium">Posture</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {owaspMatrix.map((row) => (
                <tr key={row.code} className="hover:bg-slate-800/25">
                  <td className="py-3 pr-4 font-mono font-semibold text-sky-400">
                    {row.code}
                  </td>
                  <td className="py-3 pr-4 font-medium text-slate-100">
                    {row.name}
                  </td>
                  <td className="py-3 pr-4 text-slate-300">
                    {row.enforcementMechanism}
                  </td>
                  <td className="py-3 pr-4 font-mono tabular-nums text-slate-400">
                    {row.metricLabel}
                  </td>
                  <td className="py-3 text-right">
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-semibold ${
                        row.status === 'ENFORCED'
                          ? 'text-emerald-400'
                          : row.status === 'HALTED'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {row.status === 'ALERT' && (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Scoped Memory Boundaries (ASI06) */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <Database className="h-4 w-4 text-sky-400" />
            <span>Scoped Memory Provenance Store (ASI06)</span>
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {state.memoryEntries.length} records
          </span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {state.memoryEntries.map((mem) => (
            <div
              key={mem.id}
              className="rounded-lg border border-slate-800 bg-[#090D16] p-4"
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="truncate text-sky-400">{mem.namespace}</span>
                <span
                  className={`shrink-0 ${
                    mem.trustLevel === 'VERIFIED_INTERNAL'
                      ? 'text-emerald-400'
                      : mem.trustLevel === 'EXTERNAL_UNTRUSTED'
                        ? 'text-amber-400'
                        : 'text-slate-400'
                  }`}
                >
                  {mem.trustLevel}
                </span>
              </div>
              <div className="mt-2 text-sm font-semibold text-slate-100">
                {mem.title}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {mem.content}
              </p>
              <div className="mt-2 font-mono text-[11px] text-slate-500">
                Author: {mem.authorAgentId}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Full Filterable Audit Log Table */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Immutable Hash-Chained Audit Log
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Showing {filteredAudit.length} of {state.auditLog.length} entries
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <label htmlFor="audit-search-input" className="sr-only">
                Search audit log
              </label>
              <input
                id="audit-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter actor, hash, detail..."
                className="min-h-[38px] rounded-lg border border-slate-700 bg-[#090D16] pl-8 pr-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <label htmlFor="audit-event-filter" className="sr-only">
              Filter audit event type
            </label>
            <select
              id="audit-event-filter"
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#090D16] px-3 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              {eventTypes.map((et) => (
                <option key={et} value={et}>
                  {et === 'ALL' ? 'All Events' : et}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Seq</th>
                <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                <th className="py-2.5 pr-4 font-medium">Event Type</th>
                <th className="py-2.5 pr-4 font-medium">Actor</th>
                <th className="py-2.5 pr-4 font-medium">Outcome</th>
                <th className="py-2.5 pr-4 font-medium">Details</th>
                <th className="py-2.5 text-right font-medium">SHA-256 Chain</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredAudit.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-800/25">
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                    #{entry.seq}
                  </td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {entry.timestamp.slice(11, 19)}Z
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-slate-200 whitespace-nowrap">
                    {entry.eventType}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-slate-300 whitespace-nowrap">
                    {entry.actorId}
                  </td>
                  <td className="py-2.5 pr-4">
                    <span
                      className={`font-mono font-semibold ${
                        entry.outcome === 'DENY'
                          ? 'text-rose-400'
                          : entry.outcome === 'PAUSED'
                            ? 'text-amber-400'
                            : entry.outcome === 'ALLOW'
                              ? 'text-emerald-400'
                              : 'text-slate-400'
                      }`}
                    >
                      {entry.outcome}
                    </span>
                  </td>
                  <td className="max-w-sm py-2.5 pr-4 text-slate-300">
                    {entry.details}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {entry.entryHash.slice(0, 12)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}
    </div>
  );
};
