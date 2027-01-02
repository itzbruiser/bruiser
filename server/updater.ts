import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import type { UpdateApplyResult, UpdateCheckResult } from '../src/types/bruiser.ts';
import { APP_ROOT_DIR, db } from './db.ts';

const execFileAsync = promisify(execFile);

export const GITHUB_OWNER = 'itzbruiser';
export const GITHUB_REPO = 'bruiser';
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;
export const GITHUB_PATCH_NOTES_URL = `${GITHUB_REPO_URL}/blob/main/PATCH_NOTES.md`;
const GITHUB_API_LATEST_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

const PREFERRED_ASSET_NAME = 'bruiser-ai-prebuilt.zip';
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const MAX_ZIP_DOWNLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_ENTRY_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_TOTAL_UNCOMPRESSED_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_ZIP_ENTRIES = 5000;
const MAX_REDIRECTS = 5;

const PROTECTED_ROOT_ENTRIES = new Set([
  'data',
  'logs',
  'node_modules',
  'runtime',
  '.git',
  '.env',
]);

const ROOT_DIR = APP_ROOT_DIR;

let updateInProgress = false;

interface GitHubAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

export function getCurrentVersion(): string {
  try {
    const pkgPath = path.join(ROOT_DIR, 'package.json');
    const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function canApplyLocalUpdate(): boolean {
  if (process.env['DISABLE_SELF_UPDATE'] === 'true') return false;
  // Disallow self-updating inside managed Cloud Run containers
  if (process.env['K_SERVICE']) return false;
  return true;
}

function isSupervisorManaged(): boolean {
  return process.env['BRUISER_MANAGED_BY_SUPERVISOR'] === '1';
}

function normalizeVersion(raw: string): number[] | null {
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0];
  if (!/^\d+(\.\d+){0,2}$/.test(cleaned)) return null;
  const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10));
  while (parts.length < 3) parts.push(0);
  return parts;
}

/** Returns > 0 if a > b, < 0 if a < b, 0 if equal. */
export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a);
  const pb = normalizeVersion(b);
  if (!pa || !pb) return a === b ? 0 : 1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function extractLocalPatchNotes(): string {
  try {
    const notesPath = path.join(ROOT_DIR, 'PATCH_NOTES.md');
    if (!fs.existsSync(notesPath)) return '';
    const content = fs.readFileSync(notesPath, 'utf8').replace(/\r\n/g, '\n');
    const sections = content.split(/^##\s+/m);
    // Find first section starting with a version number (e.g. "0.5.0" or "v0.5.0")
    for (let i = 1; i < sections.length; i += 1) {
      const sec = sections[i].trim();
      if (/^v?\d+\.\d+\.\d+/i.test(sec)) {
        const firstNewline = sec.indexOf('\n');
        return firstNewline === -1 ? sec : sec.slice(firstNewline + 1).trim();
      }
    }
    return content.slice(0, 4000).trim();
  } catch {
    return '';
  }
}

function selectPrebuiltAsset(assets: GitHubAsset[] | undefined): GitHubAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null;
  const exact = assets.find((a) => a.name.toLowerCase() === PREFERRED_ASSET_NAME);
  if (exact) return exact;
  return assets.find((a) => a.name.toLowerCase().endsWith('.zip')) ?? null;
}

async function fetchLatestGitHubRelease(): Promise<{
  release: GitHubReleaseResponse | null;
  statusNote: string | null;
}> {
  const version = getCurrentVersion();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(GITHUB_API_LATEST_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Bruiser-AI/${version}`,
      },
      signal: controller.signal,
    });
    if (resp.status === 404) {
      return {
        release: null,
        statusNote: 'No GitHub Release published yet. Showing local patch notes.',
      };
    }
    if (!resp.ok) {
      return {
        release: null,
        statusNote: `GitHub API returned HTTP ${resp.status}. Try again later.`,
      };
    }
    const data = (await resp.json()) as GitHubReleaseResponse;
    return { release: data, statusNote: null };
  } catch {
    return {
      release: null,
      statusNote: 'Could not reach GitHub right now. Showing local patch notes.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentVersion();
  const canApplyLocally = canApplyLocalUpdate();
  const restartManaged = isSupervisorManaged();
  const localNotes = extractLocalPatchNotes();
  const { release, statusNote } = await fetchLatestGitHubRelease();

  if (!release || !release.tag_name) {
    return {
      currentVersion,
      latestVersion: null,
      releaseTag: null,
      releaseName: null,
      releaseUrl: GITHUB_RELEASES_URL,
      repoUrl: GITHUB_REPO_URL,
      releasesUrl: GITHUB_RELEASES_URL,
      patchNotesUrl: GITHUB_PATCH_NOTES_URL,
      publishedAt: null,
      patchNotes: localNotes,
      patchNotesSource: 'local',
      updateAvailable: false,
      hasPrebuiltAsset: false,
      assetName: null,
      assetSizeBytes: null,
      canApplyLocally,
      restartManaged,
      statusNote,
      checkedAt: new Date().toISOString(),
    };
  }

  const releaseTag = release.tag_name.trim();
  const latestVersion = releaseTag.replace(/^v/i, '');
  const updateAvailable = compareVersions(latestVersion, currentVersion) > 0;
  const asset = selectPrebuiltAsset(release.assets);
  const githubNotes = typeof release.body === 'string' ? release.body.trim() : '';

  const releaseUrl =
    typeof release.html_url === 'string' &&
    release.html_url.startsWith(`${GITHUB_REPO_URL}/releases`)
      ? release.html_url
      : GITHUB_RELEASES_URL;

  return {
    currentVersion,
    latestVersion,
    releaseTag,
    releaseName: release.name?.trim() || releaseTag,
    releaseUrl,
    repoUrl: GITHUB_REPO_URL,
    releasesUrl: GITHUB_RELEASES_URL,
    patchNotesUrl: GITHUB_PATCH_NOTES_URL,
    publishedAt: release.published_at ?? null,
    patchNotes: githubNotes || localNotes,
    patchNotesSource: githubNotes ? 'github' : 'local',
    updateAvailable,
    hasPrebuiltAsset: Boolean(asset),
    assetName: asset?.name ?? null,
    assetSizeBytes: asset?.size ?? null,
    canApplyLocally,
    restartManaged,
    statusNote:
      updateAvailable && !asset
        ? 'New release found, but no pre-built zip asset is attached yet.'
        : null,
    checkedAt: new Date().toISOString(),
  };
}

function validateAllowedDownloadUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Update download URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_DOWNLOAD_HOSTS.has(host)) {
    throw new Error(`Blocked unexpected download host: ${host}`);
  }
  if (
    host === 'github.com' &&
    !parsed.pathname.toLowerCase().startsWith(`/${GITHUB_OWNER}/${GITHUB_REPO}/`)
  ) {
    throw new Error('Blocked download URL outside the official repository.');
  }
  return parsed;
}

async function downloadReleaseAsset(startUrl: string): Promise<Buffer> {
  let currentUrl = validateAllowedDownloadUrl(startUrl).toString();
  const version = getCurrentVersion();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const resp = await fetch(currentUrl, {
        headers: {
          Accept: 'application/octet-stream',
          'User-Agent': `Bruiser-AI/${version}`,
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) throw new Error('Redirect missing Location header.');
        currentUrl = validateAllowedDownloadUrl(new URL(location, currentUrl).toString()).toString();
        continue;
      }

      if (!resp.ok) {
        throw new Error(`Failed to download update (HTTP ${resp.status}).`);
      }

      const contentLength = Number(resp.headers.get('content-length') || '0');
      if (contentLength > MAX_ZIP_DOWNLOAD_BYTES) {
        throw new Error('Update archive exceeds maximum allowed size.');
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      const reader = resp.body?.getReader();
      if (!reader) {
        const arr = Buffer.from(await resp.arrayBuffer());
        if (arr.length > MAX_ZIP_DOWNLOAD_BYTES) {
          throw new Error('Update archive exceeds maximum allowed size.');
        }
        return arr;
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        totalBytes += chunk.length;
        if (totalBytes > MAX_ZIP_DOWNLOAD_BYTES) {
          await reader.cancel();
          throw new Error('Update archive exceeds maximum allowed size.');
        }
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while downloading update archive.');
}

interface ParsedZipEntry {
  relPath: string;
  content: Buffer;
}

function isProtectedPath(relPosixPath: string): boolean {
  const parts = relPosixPath.split('/').filter(Boolean);
  if (parts.length === 0) return true;
  const top = parts[0];
  if (PROTECTED_ROOT_ENTRIES.has(top)) return true;
  if (top.startsWith('.env') && top !== '.env.example') return true;
  return false;
}

/**
 * Minimal pure-Node ZIP extractor supporting Stored (0) and Deflate (8) entries.
 * Performs no shell execution, rejects symlinks and path traversal, and verifies size bounds.
 */
function parseZipBuffer(buf: Buffer): ParsedZipEntry[] {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid zip archive: missing end-of-central-directory record.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error('Update archive contains too many entries.');
  }

  const rawEntries: Array<{ rawName: string; content: Buffer }> = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Invalid zip archive: corrupted central directory.');
    }
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const externalAttrs = buf.readUInt32LE(cursor + 38);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const rawName = buf.toString('utf8', cursor + 46, cursor + 46 + nameLen).replace(/\\/g, '/');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip directories
    if (rawName.endsWith('/')) continue;

    // Reject symlinks (Unix mode 0120000 stored in upper 16 bits of external attributes)
    const unixType = (externalAttrs >>> 16) & 0o170000;
    if (unixType === 0o120000) {
      throw new Error(`Update archive contains disallowed symlink entry: ${rawName}`);
    }

    if (
      uncompressedSize > MAX_ENTRY_UNCOMPRESSED_BYTES ||
      totalUncompressed + uncompressedSize > MAX_TOTAL_UNCOMPRESSED_BYTES
    ) {
      throw new Error('Update archive exceeds safe extraction size limits.');
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error('Invalid zip archive: corrupted local file header.');
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error('Invalid zip archive: truncated entry payload.');
    }

    const compressedData = buf.subarray(dataStart, dataEnd);
    let content: Buffer;
    if (method === 0) {
      content = Buffer.from(compressedData);
    } else if (method === 8) {
      content = zlib.inflateRawSync(compressedData, {
        maxOutputLength: MAX_ENTRY_UNCOMPRESSED_BYTES,
      });
    } else {
      throw new Error(`Unsupported zip compression method: ${method}`);
    }

    totalUncompressed += content.length;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('Update archive exceeds total uncompressed size limit.');
    }

    rawEntries.push({ rawName, content });
  }

  // Strip a single common top-level wrapper folder (e.g., "bruiser-0.5.1/") if present
  let commonPrefix = '';
  if (rawEntries.length > 0 && rawEntries[0].rawName.includes('/')) {
    const candidate = `${rawEntries[0].rawName.split('/')[0]}/`;
    if (
      candidate !== 'dist/' &&
      candidate !== 'src/' &&
      candidate !== 'server/' &&
      candidate !== 'scripts/' &&
      candidate !== 'docs/' &&
      rawEntries.every((e) => e.rawName.startsWith(candidate))
    ) {
      commonPrefix = candidate;
    }
  }

  const parsed: ParsedZipEntry[] = [];
  for (const entry of rawEntries) {
    const rel = commonPrefix ? entry.rawName.slice(commonPrefix.length) : entry.rawName;
    if (!rel || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
      throw new Error(`Update archive contains disallowed absolute path: ${rel}`);
    }
    const normalized = path.posix.normalize(rel);
    if (normalized.startsWith('..') || normalized.includes('/../')) {
      throw new Error(`Update archive contains disallowed traversal path: ${rel}`);
    }
    if (isProtectedPath(normalized)) continue;
    parsed.push({ relPath: normalized, content: entry.content });
  }

  return parsed;
}

function getDepsSignature(pkgJsonText: string): string {
  try {
    const pkg = JSON.parse(pkgJsonText) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return JSON.stringify({
      dependencies: pkg.dependencies || {},
      devDependencies: pkg.devDependencies || {},
    });
  } catch {
    return '';
  }
}

export async function applyLatestUpdate(): Promise<UpdateApplyResult> {
  if (!canApplyLocalUpdate()) {
    throw new Error(
      'In-app self-update is disabled in this hosted environment. Pull or redeploy from GitHub instead.',
    );
  }
  if (updateInProgress) {
    throw new Error('An update is already in progress. Please wait.');
  }

  updateInProgress = true;
  try {
    const previousVersion = getCurrentVersion();
    const { release } = await fetchLatestGitHubRelease();
    if (!release || !release.tag_name) {
      throw new Error('No published GitHub Release was found on itzbruiser/bruiser.');
    }

    const latestVersion = release.tag_name.trim().replace(/^v/i, '');
    if (compareVersions(latestVersion, previousVersion) <= 0) {
      throw new Error(`You are already on the latest version (${previousVersion}).`);
    }

    const asset = selectPrebuiltAsset(release.assets);
    if (!asset) {
      throw new Error(
        `Release ${release.tag_name} does not include a pre-built zip bundle (${PREFERRED_ASSET_NAME}). Download it manually from GitHub Releases.`,
      );
    }

    const zipBuffer = await downloadReleaseAsset(asset.browser_download_url);
    const entries = parseZipBuffer(zipBuffer);

    const hasDistIndex = entries.some((e) => e.relPath === 'dist/index.html');
    const pkgEntry = entries.find((e) => e.relPath === 'package.json');
    if (!hasDistIndex || !pkgEntry) {
      throw new Error(
        'Release archive is missing pre-built dist/index.html or package.json. Aborting update safely.',
      );
    }

    const oldPkgText = fs.existsSync(path.join(ROOT_DIR, 'package.json'))
      ? fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')
      : '';
    const depsChanged =
      getDepsSignature(oldPkgText) !== getDepsSignature(pkgEntry.content.toString('utf8'));

    // Flush WAL and snapshot SQLite (OAuth tokens, settings, commands, viewers) before replacing app files
    db.backupBeforeUpdate(latestVersion);

    // Replace old dist/ assets cleanly once the archive has passed all validations
    const distDir = path.join(ROOT_DIR, 'dist');
    if (fs.existsSync(distDir)) {
      fs.rmSync(distDir, { recursive: true, force: true });
    }

    let filesUpdated = 0;
    for (const entry of entries) {
      const targetPath = path.resolve(ROOT_DIR, ...entry.relPath.split('/'));
      if (!targetPath.startsWith(ROOT_DIR + path.sep)) {
        throw new Error(`Blocked write outside application folder: ${entry.relPath}`);
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, entry.content);
      filesUpdated += 1;
    }

    let dependenciesInstalled = false;
    if (depsChanged) {
      const nodeDir = path.dirname(process.execPath);
      const npmCliCandidates = [
        path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
        path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
      ];
      const npmCli = npmCliCandidates.find((p) => fs.existsSync(p));
      if (npmCli) {
        await execFileAsync(process.execPath, [npmCli, 'install', '--no-audit', '--no-fund'], {
          cwd: ROOT_DIR,
          timeout: 180_000,
          windowsHide: true,
        });
        dependenciesInstalled = true;
      } else {
        await execFileAsync('npm', ['install', '--no-audit', '--no-fund'], {
          cwd: ROOT_DIR,
          timeout: 180_000,
          windowsHide: true,
        });
        dependenciesInstalled = true;
      }
    }

    const managed = isSupervisorManaged();
    setTimeout(() => {
      db.checkpoint();
      // Exit code 42 signals scripts/run-with-logs.mjs to restart cleanly on the new version.
      process.exit(42);
    }, 1200);

    return {
      ok: true,
      version: latestVersion,
      previousVersion,
      filesUpdated,
      dependenciesInstalled,
      restarting: managed,
      message: managed
        ? `Updated to v${latestVersion} (${filesUpdated} files). Restarting automatically...`
        : `Updated to v${latestVersion} (${filesUpdated} files). Please restart Bruiser AI (Start-Bruiser-AI.bat or npm run dev).`,
    };
  } finally {
    updateInProgress = false;
  }
}
