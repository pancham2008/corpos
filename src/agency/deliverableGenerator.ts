/**
 * CorpOS v4.4.0 Client Deliverable Website Generator & Client-Grade HTML Email Builder
 * (`src/agency/deliverableGenerator.ts`).
 *
 * - Routes all website builds through the 4-Agent MetaGPT SOP Assembly-Line Web Studio
 *   (`src/agency/web-studio.mjs`): Aditi (UX) -> Meera (Copy) -> Devansh & Rohan (Build) -> Zoya (QA Critic).
 * - Zero external dependencies; browser-safe (Node `fs`/`path` loaded lazily only under Node.js).
 * - Preserves exact filename conventions (`<Client>-Preview.html`, `<Client>-Final.html`,
 *   `<Client>-Preview-v2.html`, etc.) and clean HTML emails for `work_approve` & `pay_confirm`.
 */

import type {
  AgencyDeal,
  ClientBrief,
  DealEvent,
  DeliverableArtifactSet,
  InvoiceRecord,
  RevisionNote,
} from '../core/types.ts';
import {
  buildWebsiteWithWebStudio,
  escapeHtml as webStudioEscapeHtml,
  runExecutableHtmlQa,
} from './web-studio.mjs';

export interface WebStudioQaReport {
  passed: boolean;
  score: number;
  defects: string[];
  checks: Record<string, boolean>;
  byteSize: number;
  serviceCardCount: number;
}

export interface WebStudioStageEvent {
  agentId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

export { buildWebsiteWithWebStudio, runExecutableHtmlQa };

export function escapeHtml(input: string): string {
  return webStudioEscapeHtml(input);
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

export type DeliverableDealInput = Pick<
  AgencyDeal,
  'dealId' | 'clientName' | 'contactName' | 'contactEmail' | 'niche' | 'requirementsText'
> & {
  clientBrief?: ClientBrief | null;
  revisionCount?: number;
  revisionNotes?: RevisionNote[];
};

/**
 * Generates an agency-grade, self-contained, responsive HTML5 website via the 4-Agent
 * MetaGPT SOP Web Studio (Aditi -> Meera -> Devansh & Rohan -> Zoya Executable QA).
 */
export function generateClientWebsiteHtml(input: {
  deal: DeliverableDealInput;
  variant: 'preview' | 'final';
  whatsappPhone?: string | null;
  studioName?: string;
  dealEvents?: DealEvent[];
}): string {
  const built = buildWebsiteWithWebStudio({
    deal: input.deal,
    clientBrief: input.deal.clientBrief ?? null,
    revisionNotes: input.deal.revisionNotes ?? [],
    dealEvents: input.dealEvents ?? [],
    mode: input.variant,
    whatsappPhone: input.whatsappPhone ?? input.deal.clientBrief?.whatsapp_number ?? null,
  });
  return built.html;
}

function isNodeRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    Boolean(process.versions && process.versions.node)
  );
}

/**
 * Runs the 4-Agent Web Studio for both `preview` and `final` builds, verifies both via
 * Zoya's Executable HTML/JS/Mobile QA Critic, and writes HTML deliverables to disk in
 * Node.js environments with strict path-jail validation.
 */
export async function generateAndPersistDeliverableWebsites(
  deal: DeliverableDealInput,
  options?: {
    outputDir?: string;
    whatsappPhone?: string | null;
    dealEvents?: DealEvent[];
  },
): Promise<{
  previewHtml: string;
  finalHtml: string;
  artifacts: DeliverableArtifactSet;
  qa: WebStudioQaReport;
  finalQa: WebStudioQaReport;
  repairPasses: number;
  stageEvents: WebStudioStageEvent[];
}> {
  const revCount = Math.max(0, Math.round(Number(deal.revisionCount || 0)));
  const effectivePhone = options?.whatsappPhone ?? deal.clientBrief?.whatsapp_number ?? null;

  const previewBuild = buildWebsiteWithWebStudio({
    deal,
    clientBrief: deal.clientBrief ?? null,
    revisionNotes: deal.revisionNotes ?? [],
    dealEvents: options?.dealEvents ?? [],
    mode: 'preview',
    whatsappPhone: effectivePhone,
  });
  const finalBuild = buildWebsiteWithWebStudio({
    deal,
    clientBrief: deal.clientBrief ?? null,
    revisionNotes: deal.revisionNotes ?? [],
    dealEvents: options?.dealEvents ?? [],
    mode: 'final',
    whatsappPhone: effectivePhone,
  });

  const previewHtml = previewBuild.html;
  const finalHtml = finalBuild.html;
  const totalRepairPasses = previewBuild.repairPasses + finalBuild.repairPasses;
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
      qa: previewBuild.qa,
      finalQa: finalBuild.qa,
      repairPasses: totalRepairPasses,
      stageEvents: previewBuild.stageEvents,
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
      qa: previewBuild.qa,
      finalQa: finalBuild.qa,
      repairPasses: totalRepairPasses,
      stageEvents: previewBuild.stageEvents,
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
      qa: previewBuild.qa,
      finalQa: finalBuild.qa,
      repairPasses: totalRepairPasses,
      stageEvents: previewBuild.stageEvents,
    };
  }
}

/**
 * Reads a persisted HTML deliverable (`preview` or `final`) from `artifacts/deliverables/`
 * when available in Node.js, or falls back deterministically to generating it via Web Studio.
 */
export async function loadOrGenerateDeliverableHtml(
  deal: DeliverableDealInput,
  variant: 'preview' | 'final',
  options?: {
    outputDir?: string;
    whatsappPhone?: string | null;
    dealEvents?: DealEvent[];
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
      // Fallback to deterministic Web Studio generation below
    }
  }

  return {
    filename,
    content: generateClientWebsiteHtml({
      deal,
      variant,
      whatsappPhone: options?.whatsappPhone ?? deal.clientBrief?.whatsapp_number ?? null,
      dealEvents: options?.dealEvents,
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
    `Note: Free hosting ₹0; custom .in/.com domain at-actual if needed.`,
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
        <p style="margin:10px 0 0 0;font-size:12px;color:#475569;"><strong>Note:</strong> Free hosting &#8377;0; custom .in/.com domain at-actual if needed.</p>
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
