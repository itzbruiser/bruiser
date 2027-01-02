import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Database,
  ExternalLink,
  FileText,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  SystemDiagnostics,
  UpdateApplyResult,
  UpdateCheckResult,
} from '../types/bruiser.ts';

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
    <div className="space-y-1.5 text-xs leading-relaxed text-slate-300 max-h-72 overflow-y-auto pr-1">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return null;
        if (line.startsWith('### ')) {
          return (
            <p key={idx} className="font-semibold text-violet-300 pt-2 first:pt-0">
              {line.slice(4)}
            </p>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <p key={idx} className="font-semibold text-white pt-2 first:pt-0">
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
            <div key={idx} className="flex items-start gap-2 pl-1">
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
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);
  const [activeTab, setActiveTab] = useState<'updates' | 'diagnostics'>('updates');
  const [checking, setChecking] = useState(false);
  const [checkingDiag, setCheckingDiag] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [upgrading, setUpgrading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkUpdates = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await fetch('/api/update/check');
      if (!res.ok) throw new Error('Unable to check for updates.');
      const data = (await res.json()) as UpdateCheckResult;
      setInfo(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check for updates.');
    } finally {
      setChecking(false);
    }
  }, []);

  const loadDiagnostics = useCallback(async () => {
    setCheckingDiag(true);
    try {
      const res = await fetch('/api/diagnostics', { cache: 'no-store' });
      if (res.ok) {
        setDiagnostics((await res.json()) as SystemDiagnostics);
      }
    } finally {
      setCheckingDiag(false);
    }
  }, []);

  useEffect(() => {
    void checkUpdates();
  }, [checkUpdates]);

  useEffect(() => {
    if (modalOpen && activeTab === 'diagnostics') {
      void loadDiagnostics();
    }
  }, [modalOpen, activeTab, loadDiagnostics]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const handleManualBackup = async () => {
    setBackingUp(true);
    setBackupNotice(null);
    try {
      const res = await fetch('/api/diagnostics/backup', { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; backupPath?: string; error?: string };
      if (!res.ok || !data.ok) {
        setBackupNotice(data.error || 'Backup failed.');
      } else {
        setBackupNotice(`Database snapshot saved (${data.backupPath?.split(/[\\/]/).pop() || 'backup'}).`);
        await loadDiagnostics();
      }
    } catch {
      setBackupNotice('Failed to create database backup.');
    } finally {
      setBackingUp(false);
    }
  };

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
    <>
      {/* Compact Left-Rail Footer Trigger */}
      <button
        type="button"
        onClick={() => setModalOpen(true)}
        className={`w-full rounded-xl px-4 py-3 border text-left flex items-center justify-between gap-3 transition-colors ${
          info?.updateAvailable
            ? 'bg-violet-600/15 border-violet-500/40 hover:bg-violet-600/20'
            : 'bg-[#11121A] border-white/8 hover:border-white/15'
        }`}
      >
        <div className="min-w-0 flex items-center gap-2.5">
          {info?.updateAvailable ? (
            <ArrowUpCircle className="w-4 h-4 text-violet-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {info?.updateAvailable
                ? `Update v${info.latestVersion} available`
                : `Bruiser AI v${info?.currentVersion ?? '...'}`}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {info?.updateAvailable
                ? 'Click to review notes & upgrade'
                : 'Updates, backups & system check'}
            </p>
          </div>
        </div>
        <span className="text-[11px] font-medium text-violet-300 shrink-0">System</span>
      </button>

      {/* Updates & Diagnostics Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="updates-modal-title"
            className="w-full max-w-xl bg-[#11121A] border border-white/12 rounded-2xl p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="updates-modal-title" className="text-base font-semibold text-white">
                  Updates, Backups &amp; System Check
                </h2>
                <p className="font-mono-tabular text-xs text-slate-400 mt-0.5">
                  Bruiser AI v{info?.currentVersion ?? '...'}
                  {info?.latestVersion ? ` · Latest v${info.latestVersion}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    activeTab === 'updates' ? void checkUpdates() : void loadDiagnostics()
                  }
                  disabled={checking || checkingDiag || upgrading}
                  title="Refresh status"
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white disabled:opacity-50 transition-colors"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${checking || checkingDiag ? 'animate-spin' : ''}`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close system dialog"
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Tab Switch */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0C14] border border-white/8">
              <button
                type="button"
                onClick={() => setActiveTab('updates')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'updates'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>Updates &amp; Patch Notes</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('diagnostics')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'diagnostics'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>System Check &amp; Backups</span>
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 pr-0.5">
              {activeTab === 'updates' ? (
                <>
                  {info?.updateAvailable ? (
                    <div className="rounded-xl bg-violet-500/12 border border-violet-500/35 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-violet-200 inline-flex items-center gap-1.5">
                          <ArrowUpCircle className="w-4 h-4 text-violet-400 shrink-0" />
                          Version {info.latestVersion} is ready
                        </span>
                        {sizeLabel && (
                          <span className="font-mono-tabular text-[11px] text-slate-400">
                            {sizeLabel}
                          </span>
                        )}
                      </div>

                      {info.hasPrebuiltAsset && info.canApplyLocally ? (
                        <button
                          type="button"
                          onClick={() => void handleUpgrade()}
                          disabled={upgrading}
                          className="w-full py-2.5 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                        >
                          <ArrowUpCircle
                            className={`w-4 h-4 ${upgrading ? 'animate-pulse' : ''}`}
                          />
                          <span>
                            {upgrading ? 'Upgrading...' : `Upgrade to v${info.latestVersion}`}
                          </span>
                        </button>
                      ) : (
                        <a
                          href={releaseUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full py-2.5 px-4 rounded-lg bg-violet-600/85 hover:bg-violet-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <span>Open Release on GitHub</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  ) : (
                    info && (
                      <div className="flex items-center gap-2 text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {info.latestVersion
                            ? 'You are running the latest published release.'
                            : 'Running latest local build.'}
                        </span>
                      </div>
                    )
                  )}

                  {info?.statusNote && !error && (
                    <p className="text-xs text-slate-400 leading-relaxed">{info.statusNote}</p>
                  )}

                  {message && (
                    <p className="text-xs text-blue-300 bg-blue-500/10 border border-blue-500/25 rounded-lg px-3 py-2">
                      {message}
                    </p>
                  )}

                  {error && (
                    <p
                      role="alert"
                      className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2"
                    >
                      {error}
                    </p>
                  )}

                  {info?.patchNotes && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-300">
                        <span className="font-medium inline-flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-violet-400" />
                          <span>
                            {info.patchNotesSource === 'github'
                              ? `v${info.latestVersion} Patch Notes`
                              : `v${info.currentVersion} Patch Notes`}
                          </span>
                        </span>
                        {info.publishedAt && (
                          <span className="text-[11px] text-slate-500">
                            Published {new Date(info.publishedAt).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <div className="rounded-xl bg-[#0B0C14] border border-white/8 p-4">
                        <PatchNotesBlock text={info.patchNotes} />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-4">
                  {/* Database & Backups Summary */}
                  <div className="rounded-xl bg-[#0B0C14] border border-white/8 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <Database className="w-4 h-4 text-blue-400" />
                        <span>Local SQLite Database &amp; Rolling Backups</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleManualBackup()}
                        disabled={backingUp}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <HardDrive className="w-3.5 h-3.5" />
                        <span>{backingUp ? 'Backing up...' : 'Create Backup Now'}</span>
                      </button>
                    </div>

                    {diagnostics ? (
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="bg-[#151722] rounded-lg px-3 py-2">
                          <p className="text-[10px] text-slate-400">Database Size</p>
                          <p className="font-mono-tabular font-semibold text-white mt-0.5">
                            {formatBytes(diagnostics.dbSizeKb * 1024) || '0 KB'}
                          </p>
                        </div>
                        <div className="bg-[#151722] rounded-lg px-3 py-2">
                          <p className="text-[10px] text-slate-400">Saved Backups</p>
                          <p className="font-mono-tabular font-semibold text-emerald-300 mt-0.5">
                            {diagnostics.backupCount} snapshots
                          </p>
                        </div>
                        <div className="bg-[#151722] rounded-lg px-3 py-2">
                          <p className="text-[10px] text-slate-400">Node Runtime</p>
                          <p className="font-mono-tabular font-semibold text-slate-200 mt-0.5">
                            {diagnostics.nodeVersion}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">Running system check...</p>
                    )}

                    {diagnostics?.latestBackupAt && (
                      <p className="text-[11px] text-slate-400">
                        Latest backup: {new Date(diagnostics.latestBackupAt).toLocaleString()}
                      </p>
                    )}
                    {backupNotice && (
                      <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
                        {backupNotice}
                      </p>
                    )}
                  </div>

                  {/* Plain-English System Checks */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-200">Health &amp; Integration Checks</p>
                    {diagnostics?.checks.map((check) => (
                      <div
                        key={check.id}
                        className="rounded-xl bg-[#151722] border border-white/8 px-3.5 py-2.5 flex items-start gap-2.5 text-xs"
                      >
                        {check.status === 'ok' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : check.status === 'warn' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-white">{check.label}</span>
                            <span
                              className={`text-[10px] font-semibold uppercase ${
                                check.status === 'ok'
                                  ? 'text-emerald-300'
                                  : check.status === 'warn'
                                    ? 'text-amber-300'
                                    : 'text-rose-300'
                              }`}
                            >
                              {check.status}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300">{check.detail}</p>
                          {check.actionHint && (
                            <p className="text-[11px] text-violet-300">{check.actionHint}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-white/8 text-xs">
              <div className="flex items-center gap-4">
                <a
                  href={repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-slate-400 hover:text-white inline-flex items-center gap-1 transition-colors"
                >
                  <span>GitHub Repo</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={patchNotesUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-slate-400 hover:text-white inline-flex items-center gap-1 transition-colors"
                >
                  <span>Full Patch Notes</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-200 font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
