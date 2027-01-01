import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  RefreshCw,
} from 'lucide-react';
import type { UpdateApplyResult, UpdateCheckResult } from '../types/bruiser.ts';

const GITHUB_REPO_FALLBACK = 'https://github.com/itzbruiser/bruiser';
const GITHUB_PATCH_NOTES_FALLBACK = 'https://github.com/itzbruiser/bruiser/blob/main/PATCH_NOTES.md';

function safeGitHubUrl(url: string | undefined, fallback: string): string {
  if (url && url.startsWith('https://github.com/itzbruiser/bruiser')) {
    return url;
  }
  return fallback;
}

function formatBytes(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PatchNotesBlock({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <div className="space-y-1.5 text-[11px] leading-relaxed text-slate-300 max-h-52 overflow-y-auto pr-1">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return null;
        if (line.startsWith('### ')) {
          return (
            <p key={idx} className="font-semibold text-violet-300 pt-1.5 first:pt-0">
              {line.slice(4)}
            </p>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <p key={idx} className="font-semibold text-white pt-1.5 first:pt-0">
              {line.slice(3)}
            </p>
          );
        }
        if (line.startsWith('# ')) {
          return (
            <p key={idx} className="font-bold text-white pt-1 first:pt-0">
              {line.slice(2)}
            </p>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-1">
              <span className="text-violet-400 mt-0.5 shrink-0">•</span>
              <span className="break-words">{line.slice(2).replace(/\*\*/g, '')}</span>
            </div>
          );
        }
        return (
          <p key={idx} className="break-words">
            {line.replace(/\*\*/g, '')}
          </p>
        );
      })}
    </div>
  );
}

export function AppUpdateCard() {
  const [info, setInfo] = useState<UpdateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkUpdates = useCallback(async (expandIfAvailable = false) => {
    setChecking(true);
    setError(null);
    try {
      const res = await fetch('/api/update/check');
      if (!res.ok) throw new Error('Unable to check for updates.');
      const data = (await res.json()) as UpdateCheckResult;
      setInfo(data);
      if (expandIfAvailable && data.updateAvailable) {
        setShowNotes(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check for updates.');
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkUpdates(true);
  }, [checkUpdates]);

  const handleUpgrade = async () => {
    if (!info?.updateAvailable || upgrading) return;
    setUpgrading(true);
    setError(null);
    setMessage(`Downloading and installing v${info.latestVersion}...`);

    try {
      const res = await fetch('/api/update/apply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'bruiser-updater',
        },
      });
      const data = (await res.json()) as Partial<UpdateApplyResult> & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Update failed.');
      }

      setMessage(data.message || `Updated to v${data.version}.`);

      if (data.restarting) {
        // Poll until the supervisor restarts the server on the new version, then reload.
        const targetVersion = data.version;
        let attempts = 0;
        const poll = window.setInterval(async () => {
          attempts += 1;
          if (attempts > 30) {
            window.clearInterval(poll);
            setUpgrading(false);
            setMessage(
              `Update v${targetVersion} installed. Refresh this page if it does not reload automatically.`,
            );
            return;
          }
          try {
            const check = await fetch('/api/update/check', { cache: 'no-store' });
            if (check.ok) {
              const latest = (await check.json()) as UpdateCheckResult;
              if (latest.currentVersion === targetVersion) {
                window.clearInterval(poll);
                window.location.reload();
              }
            }
          } catch {
            // Expected briefly while server restarts
          }
        }, 1500);
      } else {
        setUpgrading(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
      setMessage(null);
      setUpgrading(false);
    }
  };

  const repoUrl = safeGitHubUrl(info?.repoUrl, GITHUB_REPO_FALLBACK);
  const releaseUrl = safeGitHubUrl(info?.releaseUrl, `${GITHUB_REPO_FALLBACK}/releases`);
  const patchNotesUrl = safeGitHubUrl(info?.patchNotesUrl, GITHUB_PATCH_NOTES_FALLBACK);
  const sizeLabel = formatBytes(info?.assetSizeBytes ?? null);

  return (
    <div className="bg-[#11121A] border border-white/8 rounded-2xl p-5 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-white">Updates & Releases</h3>
          <p className="font-mono-tabular text-[11px] text-slate-400 mt-0.5">
            Installed v{info?.currentVersion ?? '...'}
            {info?.latestVersion ? ` · Latest v${info.latestVersion}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void checkUpdates(false)}
          disabled={checking || upgrading}
          title="Check for updates on GitHub"
          className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Status banner */}
      {info?.updateAvailable ? (
        <div className="rounded-xl bg-violet-500/12 border border-violet-500/35 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-violet-200 inline-flex items-center gap-1.5">
              <ArrowUpCircle className="w-3.5 h-3.5 text-violet-400 shrink-0" />
              v{info.latestVersion} available
            </span>
            {sizeLabel && (
              <span className="font-mono-tabular text-[10px] text-slate-400">{sizeLabel}</span>
            )}
          </div>

          {info.hasPrebuiltAsset && info.canApplyLocally ? (
            <button
              type="button"
              onClick={() => void handleUpgrade()}
              disabled={upgrading}
              className="w-full py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <ArrowUpCircle className={`w-3.5 h-3.5 ${upgrading ? 'animate-pulse' : ''}`} />
              <span>{upgrading ? 'Upgrading...' : `Upgrade to v${info.latestVersion}`}</span>
            </button>
          ) : (
            <a
              href={releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full py-2 px-3 rounded-lg bg-violet-600/80 hover:bg-violet-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>Open Release on GitHub</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      ) : (
        info && (
          <div className="flex items-center gap-2 text-[11px] text-emerald-300/90">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {info.latestVersion ? 'You are on the latest release.' : 'Up to date locally.'}
            </span>
          </div>
        )
      )}

      {info?.statusNote && !error && (
        <p className="text-[11px] text-slate-400 leading-snug">{info.statusNote}</p>
      )}

      {message && (
        <p className="text-[11px] text-blue-300 bg-blue-500/10 border border-blue-500/25 rounded-lg px-2.5 py-2 leading-snug">
          {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-2 leading-snug"
        >
          {error}
        </p>
      )}

      {/* Patch notes toggle */}
      {info?.patchNotes && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowNotes((prev) => !prev)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
          >
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>
                {info.patchNotesSource === 'github'
                  ? `v${info.latestVersion} Patch Notes`
                  : `v${info.currentVersion} Patch Notes`}
              </span>
            </span>
            <span className="text-slate-500">{showNotes ? 'Hide' : 'Show'}</span>
          </button>

          {showNotes && (
            <div className="rounded-xl bg-[#0B0C14] border border-white/8 p-3">
              {info.publishedAt && (
                <p className="text-[10px] text-slate-500 mb-2">
                  Published {new Date(info.publishedAt).toLocaleDateString()}
                </p>
              )}
              <PatchNotesBlock text={info.patchNotes} />
            </div>
          )}
        </div>
      )}

      {/* Direct GitHub & Patch Notes links */}
      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/8 text-[11px]">
        <a
          href={repoUrl}
          target="_blank"
          rel="noreferrer"
          className="text-slate-400 hover:text-white inline-flex items-center gap-1 transition-colors"
        >
          <span>GitHub</span>
          <ExternalLink className="w-3 h-3" />
        </a>
        <a
          href={patchNotesUrl}
          target="_blank"
          rel="noreferrer"
          className="text-slate-400 hover:text-white inline-flex items-center gap-1 transition-colors"
        >
          <span>Patch Notes</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
