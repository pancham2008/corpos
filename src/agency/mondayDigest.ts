/**
 * CorpOS v4.2.0 Monday CEO Revenue Digest (Naina BI Analyst -> Aarav CEO).
 *
 * Summarizes:
 *   - Collected INR revenue (PAID invoices + DELIVERED_AND_PAID deals)
 *   - Pending payment-gated deals (PAYMENT_PENDING_OWNER_CONFIRM)
 *   - Pending Owner 1-Click approvals (deals + ASI09 tickets)
 *   - Stalled follow-ups due for Kabir (SOFT_OBJECTION_FOLLOWUP / FOLLOW_UP_LATER)
 *   - Single highest-priority Top 1 Owner Action
 *
 * Dispatches to Telegram Owner Bot when env credentials are present and
 * `sendTelegram !== false`, logging `MONDAY_DIGEST_SENT` under `exec-ceo`.
 */

import { nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import type { MondayDigestReport } from '../core/types.ts';

export interface MondayDigestOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  sendTelegram?: boolean;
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

export async function generateMondayDigest(
  orchestrator: CorpOSOrchestrator,
  options?: MondayDigestOptions,
): Promise<MondayDigestReport> {
  const nowDate = options?.now ?? new Date();
  const generatedAt = nowDate.toISOString() || nowIso();
  const state = orchestrator.getState();

  const deals = state.agencyDeals || [];
  const invoices = state.invoices || [];
  const approvals = state.approvals || [];

  const paidDeals = deals.filter((d) => d.status === 'DELIVERED_AND_PAID');
  const paidDealInvoiceIds = new Set(
    paidDeals.map((d) => d.invoiceId).filter((id): id is string => Boolean(id)),
  );
  const standalonePaidInvoices = invoices.filter(
    (inv) => inv.status === 'PAID' && !paidDealInvoiceIds.has(inv.invoiceId),
  );

  const collectedRevenueInr =
    paidDeals.reduce((acc, d) => acc + (Number(d.amountInr) || 0), 0) +
    standalonePaidInvoices.reduce((acc, inv) => acc + (Number(inv.amountInr) || 0), 0);

  const pendingPaymentDeals = deals.filter(
    (d) => d.status === 'PAYMENT_PENDING_OWNER_CONFIRM',
  );
  const pendingPaymentInr = pendingPaymentDeals.reduce(
    (acc, d) => acc + (Number(d.amountInr) || 0),
    0,
  );

  const awaitingDealGates = deals.filter(
    (d) =>
      d.status === 'LEAD_PENDING_OWNER' ||
      d.status === 'INTERESTED_PENDING_BUILD' ||
      d.status === 'WORK_READY_PENDING_OWNER',
  );
  const pendingAsi09Count = approvals.filter((a) => a.status === 'PENDING').length;
  const awaitingOwnerApprovalCount = awaitingDealGates.length + pendingAsi09Count;

  const stalledFollowups = deals.filter((d) => {
    if (d.optedOut || d.status === 'HARD_OPT_OUT') return false;
    if (d.status !== 'SOFT_OBJECTION_FOLLOWUP' && d.status !== 'FOLLOW_UP_LATER') {
      return false;
    }
    if (d.followupCount >= d.maxFollowups) return false;
    if (!d.nextFollowupAt) return true;
    return new Date(d.nextFollowupAt).getTime() <= nowDate.getTime();
  });

  // Determine the single highest-impact Owner action
  let topOwnerAction =
    'Run `agency discover "<city>" "<category>"` with Raghav & Kavya to fill this week’s lead queue.';
  if (pendingPaymentDeals.length > 0) {
    const top = pendingPaymentDeals[0];
    topOwnerAction = `Confirm payment (INR ${top.amountInr.toLocaleString('en-IN')}) for ${top.clientName} (${top.dealId}) to unlock final delivery.`;
  } else if (awaitingDealGates.length > 0) {
    const top = awaitingDealGates[0];
    topOwnerAction = `Review 1-Click gate (${top.status}) for ${top.clientName} (${top.dealId}, INR ${top.amountInr.toLocaleString('en-IN')}).`;
  } else if (stalledFollowups.length > 0) {
    const top = stalledFollowups[0];
    topOwnerAction = `Trigger Kabir’s due follow-up for ${top.clientName} (${top.dealId}).`;
  } else if (pendingAsi09Count > 0) {
    topOwnerAction = `Review ${pendingAsi09Count} pending ASI09 approval ticket(s) in Owner Inbox.`;
  }

  const summaryText = [
    `Monday CEO Revenue Digest (${generatedAt.slice(0, 10)}) — Compiled by Naina (BI) for Aarav (CEO)`,
    `• Collected Revenue: INR ${collectedRevenueInr.toLocaleString('en-IN')} (${paidDeals.length} paid deal${paidDeals.length === 1 ? '' : 's'})`,
    `• Pending Payment-Gated Deals: INR ${pendingPaymentInr.toLocaleString('en-IN')} (${pendingPaymentDeals.length} awaiting confirmation)`,
    `• Pending Owner Approvals: ${awaitingOwnerApprovalCount} (${awaitingDealGates.length} agency gates, ${pendingAsi09Count} ASI09 tickets)`,
    `• Stalled Follow-Ups Due: ${stalledFollowups.length}`,
    `• Top 1 Owner Action: ${topOwnerAction}`,
  ].join('\n');

  let telegramSent = false;
  const env = readEnv(options?.env);
  if (
    options?.sendTelegram !== false &&
    env.CORPOS_TELEGRAM_BOT_TOKEN &&
    env.CORPOS_TELEGRAM_CHAT_ID
  ) {
    const { sendOwnerAlert } = await import('../integrations/telegramBot.ts');
    const res = await sendOwnerAlert(
      'INFO',
      'Monday CEO Revenue Digest',
      summaryText,
      {
        env,
        fetchImpl: options?.fetchImpl,
      },
    );
    telegramSent = res.sent;
  }

  await orchestrator.appendAudit({
    actorId: 'exec-ceo',
    eventType: 'MONDAY_DIGEST_SENT',
    targetId: `digest-${generatedAt.slice(0, 10)}`,
    outcome: 'ALLOW',
    details: `Naina (BI) -> Aarav (CEO) Monday Revenue Digest generated: collected=INR ${collectedRevenueInr}, pendingPayment=INR ${pendingPaymentInr}, stalledFollowups=${stalledFollowups.length}, telegramSent=${telegramSent}.`,
  });

  return {
    generatedAt,
    authoredBy: 'data-analyst',
    reviewedBy: 'exec-ceo',
    collectedRevenueInr,
    paidDealsCount: paidDeals.length,
    pendingPaymentInr,
    pendingPaymentDealsCount: pendingPaymentDeals.length,
    awaitingOwnerApprovalCount,
    stalledFollowupsCount: stalledFollowups.length,
    topOwnerAction,
    summaryText,
    telegramSent,
  };
}
