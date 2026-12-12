/**
 * CorpOS v4.11.0 Cloudflare Pages Live Deploy Adapter (`Sameer` `eng-devops`).
 *
 * Pure Node.js ESM built-ins only (`node:fs`, `node:path`, native `fetch`, `FormData`, `Blob`):
 *   - Automatically injects the universal CorpOS `_headers` security file into every deploy bundle
 *     before upload (`Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
 *     `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`).
 *   - Reads `CORPOS_CF_ACCOUNT_ID` and `CORPOS_CF_TOKEN` strictly from `process.env` (NEVER stored in SQLite).
 *   - Supports injected `fetchImpl` for 100% hermetic tests.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  generateManagedHostingSecurityHeaders,
  type ManagedHostingHeadersOptions,
} from '../core/security.ts';

const CF_PROJECT_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/;
const SKIPPED_ENTRIES = new Set(['.git', '.env', '.env.local', '.DS_Store', 'node_modules']);

export interface CloudflareBundleFile {
  relativePath: string;
  content: Buffer;
  contentType: string;
}

export interface PreparedCloudflareBundle {
  rootDir: string;
  files: CloudflareBundleFile[];
  headersFilePath: string;
  headersContent: string;
  securityHeadersApplied: boolean;
}

export interface CloudflareDeployOptions {
  dirPath: string;
  projectSlug: string;
  branch?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  headersOptions?: ManagedHostingHeadersOptions;
}

export interface CloudflareDeployResult {
  ok: boolean;
  agentId: 'eng-devops';
  projectSlug: string;
  liveUrl: string;
  deploymentUrl: string;
  deploymentId: string | null;
  filesUploaded: number;
  securityHeadersApplied: boolean;
  headersFilePath: string;
  statusCode: number;
  error?: string;
}

/**
 * Validates and normalizes a Cloudflare Pages project slug (`https://<slug>.pages.dev`).
 */
export function validateCloudflareProjectSlug(rawSlug: string): string {
  const normalized = String(rawSlug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 58);

  if (!normalized || !CF_PROJECT_SLUG_RE.test(normalized)) {
    throw new Error(
      `Invalid Cloudflare Pages project slug "${rawSlug}". Use lowercase letters, numbers, and hyphens.`,
    );
  }
  return normalized;
}

function guessContentType(relativePath: string): string {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.ico')) return 'image/x-icon';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.txt') || lower === '_headers' || lower === '_redirects') {
    return 'text/plain; charset=utf-8';
  }
  return 'application/octet-stream';
}

function collectBundleFiles(rootDir: string, currentDir: string, out: CloudflareBundleFile[]): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIPPED_ENTRIES.has(entry.name)) continue;
    // Skip symbolic links to prevent escaping the bundle directory
    if (entry.isSymbolicLink()) continue;

    const fullPath = path.resolve(currentDir, entry.name);
    if (!fullPath.startsWith(rootDir + path.sep)) {
      throw new Error(`Path confinement violation detected for "${entry.name}".`);
    }

    if (entry.isDirectory()) {
      collectBundleFiles(rootDir, fullPath, out);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
      out.push({
        relativePath: rel,
        content: fs.readFileSync(fullPath),
        contentType: guessContentType(rel),
      });
    }
  }
}

/**
 * Prepares a static website directory for Cloudflare Pages deployment and
 * ALWAYS injects the universal CorpOS `_headers` security file into the bundle.
 */
export function prepareCloudflarePagesBundle(
  dirPath: string,
  headersOptions: ManagedHostingHeadersOptions = {},
): PreparedCloudflareBundle {
  const rootDir = path.resolve(String(dirPath || '').trim());
  if (!rootDir || !fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    throw new Error(`Deploy directory does not exist or is not a folder: "${dirPath}"`);
  }

  const headersContent = generateManagedHostingSecurityHeaders(headersOptions);
  const headersFilePath = path.resolve(rootDir, '_headers');
  if (!headersFilePath.startsWith(rootDir + path.sep)) {
    throw new Error('Failed path confinement check for _headers file.');
  }

  // Always write/refresh the universal _headers security shield into the bundle
  fs.writeFileSync(headersFilePath, headersContent, 'utf8');

  const files: CloudflareBundleFile[] = [];
  collectBundleFiles(rootDir, rootDir, files);
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  const hasHeaders = files.some((f) => f.relativePath === '_headers');
  return {
    rootDir,
    files,
    headersFilePath,
    headersContent,
    securityHeadersApplied: hasHeaders,
  };
}

/**
 * Deploys a static site folder to Cloudflare Pages via Direct Upload API (`Sameer` `eng-devops`).
 * - Strictly reads `CORPOS_CF_ACCOUNT_ID` and `CORPOS_CF_TOKEN` from `env` (`process.env`).
 * - Automatically injects `_headers` security shield before upload.
 * - NEVER logs or persists credentials to SQLite or stdout.
 */
export async function deployDirectoryToCloudflarePages(
  options: CloudflareDeployOptions,
): Promise<CloudflareDeployResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const slug = validateCloudflareProjectSlug(options.projectSlug);
  const branch = String(options.branch || 'main').trim() || 'main';

  const accountId = String(env.CORPOS_CF_ACCOUNT_ID || '').trim();
  const apiToken = String(env.CORPOS_CF_TOKEN || '').trim();

  if (!accountId || !apiToken) {
    throw new Error(
      'Missing Cloudflare Pages credentials in environment: set CORPOS_CF_ACCOUNT_ID and CORPOS_CF_TOKEN in process.env.',
    );
  }
  if (!/^[a-f0-9A-F0-9_-]{8,64}$/.test(accountId)) {
    throw new Error('Invalid CORPOS_CF_ACCOUNT_ID format in environment.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available for Cloudflare Pages deployment.');
  }

  const bundle = prepareCloudflarePagesBundle(options.dirPath, options.headersOptions);
  if (bundle.files.length === 0) {
    throw new Error(`No deployable files found in "${bundle.rootDir}".`);
  }

  const form = new FormData();
  form.append('branch', branch);

  const manifest: Record<string, string> = {};
  for (const file of bundle.files) {
    const routePath = `/${file.relativePath}`;
    manifest[routePath] = file.relativePath;
    const blob = new Blob([new Uint8Array(file.content)], { type: file.contentType });
    form.append(file.relativePath, blob, file.relativePath);
  }
  form.append('manifest', JSON.stringify(manifest));

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(slug)}/deployments`;

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
    },
    body: form,
  });

  let parsedBody: Record<string, unknown> | null = null;
  try {
    parsedBody = (await response.json()) as Record<string, unknown>;
  } catch {
    parsedBody = null;
  }

  const resultObj =
    parsedBody && typeof parsedBody.result === 'object' && parsedBody.result !== null
      ? (parsedBody.result as Record<string, unknown>)
      : null;

  const liveUrl = `https://${slug}.pages.dev`;
  const deploymentUrl =
    typeof resultObj?.url === 'string' && /^https:\/\//i.test(resultObj.url)
      ? resultObj.url
      : liveUrl;
  const deploymentId = typeof resultObj?.id === 'string' ? resultObj.id : null;

  if (!response.ok || (parsedBody && parsedBody.success === false)) {
    const errors = Array.isArray(parsedBody?.errors)
      ? parsedBody.errors
          .map((e) => (typeof e === 'object' && e && 'message' in e ? String((e as { message?: unknown }).message) : String(e)))
          .filter(Boolean)
          .join('; ')
      : '';
    return {
      ok: false,
      agentId: 'eng-devops',
      projectSlug: slug,
      liveUrl,
      deploymentUrl,
      deploymentId,
      filesUploaded: bundle.files.length,
      securityHeadersApplied: bundle.securityHeadersApplied,
      headersFilePath: bundle.headersFilePath,
      statusCode: response.status,
      error: errors || `Cloudflare Pages API returned HTTP ${response.status}`,
    };
  }

  return {
    ok: true,
    agentId: 'eng-devops',
    projectSlug: slug,
    liveUrl,
    deploymentUrl,
    deploymentId,
    filesUploaded: bundle.files.length,
    securityHeadersApplied: bundle.securityHeadersApplied,
    headersFilePath: bundle.headersFilePath,
    statusCode: response.status,
  };
}
