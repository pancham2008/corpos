/**
 * CorpOS v2.0.0 Path-Jailed Read-Only Workspace & License Scanner.
 * - Strictly confined to `baseDir` (defaults to `process.cwd()`).
 * - Rejects `..` segments, NUL bytes, absolute paths, and symlinks escaping the jail.
 * - Used by `sec-ciso` (`workspace.scan_secrets`) and `legal-manager` (`workspace.scan_licenses`).
 */

import fs from 'node:fs';
import path from 'node:path';
import { scanForSecrets } from '../core/security.ts';
import { stampLegalOutput } from '../core/analytics.ts';

export class PathJailError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PathJailError';
    this.code = 'PATH_JAIL_VIOLATION';
  }
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.corpos',
  '.playwright-cli',
  'coverage',
  '.cache',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.yml',
  '.yaml',
  '.env',
  '.example',
  '.txt',
  '.html',
  '.css',
  '.sh',
  '.toml',
]);

const MAX_SCAN_FILE_BYTES = 256 * 1024;
const MAX_SCAN_FILES = 400;

const PERMISSIVE_LICENSES = new Set([
  'MIT',
  'ISC',
  'BSD-2-CLAUSE',
  'BSD-3-CLAUSE',
  'APACHE-2.0',
  '0BSD',
  'UNLICENSE',
  'CC0-1.0',
  'BLUEOAK-1.0.0',
]);

const COPYLEFT_PATTERNS = [/GPL/i, /AGPL/i, /LGPL/i, /MPL/i, /EPL/i, /SSPL/i];

/**
 * Resolves a relative path strictly inside `baseDir`, blocking traversal and symlink escapes.
 * @param {string} baseDir
 * @param {string} relPath
 * @returns {string}
 */
export function resolveJailedPath(baseDir, relPath = '.') {
  if (typeof baseDir !== 'string' || !baseDir.trim()) {
    throw new PathJailError('Workspace base directory is required.');
  }
  if (typeof relPath !== 'string') {
    throw new PathJailError('Relative path must be a string.');
  }
  if (relPath.includes('\0')) {
    throw new PathJailError('NUL byte forbidden in workspace path.');
  }
  if (path.isAbsolute(relPath)) {
    throw new PathJailError(`Absolute path "${relPath}" is forbidden outside workspace jail.`);
  }

  const normalizedSegments = relPath.split(/[\\/]+/).filter(Boolean);
  if (normalizedSegments.includes('..')) {
    throw new PathJailError(`Path traversal ("..") rejected in "${relPath}".`);
  }

  const realBase = fs.realpathSync(path.resolve(baseDir));
  const candidate = path.resolve(realBase, relPath || '.');

  if (candidate !== realBase && !candidate.startsWith(realBase + path.sep)) {
    throw new PathJailError(`Resolved path "${relPath}" escapes workspace root.`);
  }

  if (fs.existsSync(candidate)) {
    const realCandidate = fs.realpathSync(candidate);
    if (
      realCandidate !== realBase &&
      !realCandidate.startsWith(realBase + path.sep)
    ) {
      throw new PathJailError(
        `Symlink target for "${relPath}" escapes workspace jail.`,
      );
    }
    return realCandidate;
  }

  return candidate;
}

function classifyLicense(licenseExpr) {
  if (!licenseExpr || licenseExpr === 'UNKNOWN') return 'unknown';
  const upper = String(licenseExpr).trim().toUpperCase();
  if (PERMISSIVE_LICENSES.has(upper)) return 'permissive';
  if (COPYLEFT_PATTERNS.some((re) => re.test(upper))) return 'copyleft';
  if (
    upper.includes('MIT') ||
    upper.includes('APACHE') ||
    upper.includes('BSD') ||
    upper.includes('ISC')
  ) {
    return 'permissive';
  }
  return 'other';
}

/**
 * Read-only SPDX open-source license audit on a workspace `package.json`.
 * Output assessment is deterministically stamped with the mandatory Legal Guardrail.
 * @param {string} baseDir
 * @param {string} relPath
 */
export function scanWorkspaceLicenses(
  baseDir = process.cwd(),
  relPath = 'package.json',
) {
  const pkgPath = resolveJailedPath(baseDir, relPath);
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`Manifest not found inside workspace: ${relPath}`);
  }
  const raw = fs.readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(raw);

  const entries = [];
  const allDeps = [
    ...Object.entries(pkg.dependencies || {}).map(([name, version]) => ({
      name,
      version,
      scope: 'runtime',
    })),
    ...Object.entries(pkg.devDependencies || {}).map(([name, version]) => ({
      name,
      version,
      scope: 'dev',
    })),
  ];

  for (const dep of allDeps) {
    let license = 'UNKNOWN';
    try {
      const depPkgRel = path.join('node_modules', ...dep.name.split('/'), 'package.json');
      const depPkgPath = resolveJailedPath(baseDir, depPkgRel);
      if (fs.existsSync(depPkgPath)) {
        const depPkg = JSON.parse(fs.readFileSync(depPkgPath, 'utf8'));
        if (typeof depPkg.license === 'string') {
          license = depPkg.license;
        } else if (depPkg.license && typeof depPkg.license.type === 'string') {
          license = depPkg.license.type;
        }
      }
    } catch {
      // Ignore missing or out-of-jail symlinked dependency manifests
    }

    entries.push({
      name: dep.name,
      versionRange: dep.version,
      scope: dep.scope,
      license,
      category: classifyLicense(license),
    });
  }

  const summary = {
    totalDependencies: entries.length,
    permissive: entries.filter((e) => e.category === 'permissive').length,
    copyleft: entries.filter((e) => e.category === 'copyleft').length,
    unknown: entries.filter((e) => e.category === 'unknown').length,
    other: entries.filter((e) => e.category === 'other').length,
  };

  const assessmentBody = [
    `SPDX License Audit for ${pkg.name || 'workspace'}@${pkg.version || '0.0.0'} (root license: ${pkg.license || 'UNSPECIFIED'}).`,
    `Inspected ${summary.totalDependencies} dependencies: ${summary.permissive} permissive, ${summary.copyleft} copyleft, ${summary.unknown} unknown.`,
    summary.copyleft > 0
      ? `Flagged copyleft packages for counsel review: ${entries
          .filter((e) => e.category === 'copyleft')
          .map((e) => `${e.name} (${e.license})`)
          .join(', ')}.`
      : 'No strong copyleft packages detected in inspected manifests.',
  ].join('\n');

  return {
    scannedAt: new Date().toISOString(),
    auditedBy: 'legal-manager',
    manifestPath: path.relative(fs.realpathSync(path.resolve(baseDir)), pkgPath),
    packageName: pkg.name || 'unknown',
    packageVersion: pkg.version || '0.0.0',
    packageLicense: pkg.license || 'UNSPECIFIED',
    summary,
    dependencies: entries,
    assessment: stampLegalOutput('legal-manager', assessmentBody),
  };
}

function isLikelyTextFile(fileName) {
  const lower = fileName.toLowerCase();
  if (lower.startsWith('.env')) return true;
  const ext = path.extname(lower);
  return TEXT_EXTENSIONS.has(ext);
}

/**
 * Read-only path-jailed workspace secret scanner for `sec-ciso`.
 * Never returns raw secret strings — only rule IDs, file locations, and masked samples.
 * @param {string} baseDir
 * @param {string} relDir
 * @param {{ maxFiles?: number }} options
 */
export function scanWorkspaceSecrets(
  baseDir = process.cwd(),
  relDir = '.',
  options = {},
) {
  const realBase = fs.realpathSync(path.resolve(baseDir));
  const scanRoot = resolveJailedPath(realBase, relDir);
  const maxFiles = options.maxFiles ?? MAX_SCAN_FILES;

  const findings = [];
  let scannedFiles = 0;

  const walk = (dirPath) => {
    if (scannedFiles >= maxFiles) return;
    let items;
    try {
      items = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }

    for (const item of items) {
      if (scannedFiles >= maxFiles) break;
      const fullPath = path.join(dirPath, item.name);

      if (item.isDirectory()) {
        if (SKIP_DIRS.has(item.name)) continue;
        // Verify realpath remains inside jail before recursing
        let realChild;
        try {
          realChild = fs.realpathSync(fullPath);
        } catch {
          continue;
        }
        if (realChild !== realBase && !realChild.startsWith(realBase + path.sep)) {
          continue;
        }
        walk(realChild);
        continue;
      }

      if (item.isSymbolicLink()) {
        let realTarget;
        try {
          realTarget = fs.realpathSync(fullPath);
        } catch {
          continue;
        }
        if (realTarget !== realBase && !realTarget.startsWith(realBase + path.sep)) {
          continue;
        }
        const stat = fs.statSync(realTarget);
        if (stat.isDirectory()) continue;
      }

      if (!isLikelyTextFile(item.name)) continue;

      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.size > MAX_SCAN_FILE_BYTES) continue;

      scannedFiles += 1;
      const content = fs.readFileSync(fullPath, 'utf8');
      const result = scanForSecrets(content);
      if (!result.clean) {
        const relFile = path.relative(realBase, fullPath);
        for (const f of result.findings) {
          const line = content.slice(0, f.index).split('\n').length;
          findings.push({
            file: relFile,
            line,
            ruleId: f.ruleId,
            label: f.label,
            maskedSample: f.maskedSample,
          });
        }
      }
    }
  };

  const rootStat = fs.statSync(scanRoot);
  if (rootStat.isFile()) {
    scannedFiles = 1;
    const content = fs.readFileSync(scanRoot, 'utf8');
    const result = scanForSecrets(content);
    const relFile = path.relative(realBase, scanRoot);
    for (const f of result.findings) {
      const line = content.slice(0, f.index).split('\n').length;
      findings.push({
        file: relFile,
        line,
        ruleId: f.ruleId,
        label: f.label,
        maskedSample: f.maskedSample,
      });
    }
  } else {
    walk(scanRoot);
  }

  return {
    scannedAt: new Date().toISOString(),
    auditedBy: 'sec-ciso',
    scannedFiles,
    clean: findings.length === 0,
    findings,
  };
}
