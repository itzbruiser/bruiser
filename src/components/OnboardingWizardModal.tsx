import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  MonitorPlay,
  Radio,
  RefreshCw,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { AVATAR_OPTIONS } from '../types/bruiser.ts';
import type {
  BruiserSettings,
  ObsBridgeStatus,
  PlatformAccountsStatus,
} from '../types/bruiser.ts';
import { AvatarStage } from './AvatarStage.tsx';

interface OnboardingWizardModalProps {
  settings: BruiserSettings;
  accounts: PlatformAccountsStatus;
  obsStatus: ObsBridgeStatus;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onComplete: () => Promise<void>;
  onClose: () => void;
  onOpenOverlaysTab: () => void;
}

const TOTAL_STEPS = 5;

export function OnboardingWizardModal({
  settings,
  accounts,
  obsStatus,
  onUpdateSettings,
  onComplete,
  onClose,
  onOpenOverlaysTab,
}: OnboardingWizardModalProps) {
  const [step, setStep] = useState(1);
  const [botNameDraft, setBotNameDraft] = useState(settings.botName || 'Bruiser');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checkingAi, setCheckingAi] = useState(false);
  const [obsAdding, setObsAdding] = useState(false);
  const [obsAddMessage, setObsAddMessage] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState<{
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    ollamaAvailable: boolean;
  } | null>(null);

  useEffect(() => {
    setBotNameDraft(settings.botName || 'Bruiser');
  }, [settings.botName]);

  const checkProviders = useCallback(async () => {
    setCheckingAi(true);
    try {
      const r = await fetch('/api/providers/status', { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        setProviderStatus(d);
      }
    } finally {
      setCheckingAi(false);
    }
  }, []);

  useEffect(() => {
    void checkProviders();
  }, [checkProviders]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const copyValue = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  const commitBotName = async () => {
    const clean = botNameDraft.trim() || 'Bruiser';
    setBotNameDraft(clean);
    if (clean !== settings.botName) {
      await onUpdateSettings({ botName: clean });
    }
  };

  const handleAddOverlayToObs = async () => {
    setObsAdding(true);
    setObsAddMessage(null);
    try {
      const res = await fetch('/api/obs/add-overlay-source', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overlayUrl: `${origin}/?overlay=all` }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      setObsAddMessage(res.ok ? data.message || 'Overlay added to OBS!' : data.error || 'Could not add overlay.');
    } catch {
      setObsAddMessage('Could not contact OBS Bridge. Check your OBS WebSocket connection.');
    } finally {
      setObsAdding(false);
    }
  };

  const activeName = botNameDraft.trim() || 'Bruiser';
  const aiReady = Boolean(providerStatus?.geminiConfigured || providerStatus?.ollamaAvailable || providerStatus?.openaiConfigured);
  const platformReady = Boolean(accounts.twitch.ircConnected || accounts.twitch.connected || accounts.youtube.connected);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-[#11121A] border border-white/12 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
            <div>
              <h2 id="onboarding-title" className="text-base font-semibold text-white">
                Bruiser AI Beginner Setup Guide
              </h2>
              <p className="text-[11px] text-slate-400">
                Step {step} of {TOTAL_STEPS} · Everything stays saved locally on your PC
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Strip */}
        <div className="px-6 pt-3 pb-2 bg-[#0D0E15]/60 border-b border-white/6 flex items-center gap-2">
          {[
            { num: 1, label: 'Bot Identity' },
            { num: 2, label: 'Free AI Key' },
            { num: 3, label: 'Link Accounts' },
            { num: 4, label: 'OBS / Streamlabs' },
            { num: 5, label: 'Ready Check' },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              onClick={() => {
                if (step === 1) void commitBotName();
                setStep(s.num);
              }}
              className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors truncate ${
                step === s.num
                  ? 'bg-violet-600 text-white font-semibold'
                  : step > s.num
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                    : 'bg-[#151722] text-slate-400 hover:text-slate-200'
              }`}
            >
              {s.num}. {s.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <p className="text-sm text-white font-semibold inline-flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-violet-400" />
                  <span>Name Your Virtual Co-Host & Pick an Animated Avatar</span>
                </p>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  <strong>Bruiser AI</strong> is the studio program — you can name your on-screen co-host anything you like (e.g., <em>Nova</em>, <em>Milo</em>, <em>Vex</em>, or <em>Bruiser</em>). Chatters can trigger it with <code className="font-mono-tabular text-violet-300">!{activeName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bruiser'}</code> or <code className="font-mono-tabular text-violet-300">@{activeName}</code>.
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="wizard-bot-name" className="block text-xs font-medium text-slate-300">
                  Co-Host Bot Name
                </label>
                <div className="flex gap-2">
                  <input
                    id="wizard-bot-name"
                    type="text"
                    value={botNameDraft}
                    onChange={(e) => setBotNameDraft(e.target.value)}
                    onBlur={() => void commitBotName()}
                    placeholder="Bruiser"
                    className="flex-1 bg-[#151722] border border-white/12 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-violet-500"
                  />
                  <button
                    type="button"
                    onClick={() => void commitBotName()}
                    className="px-4 py-2 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/35 text-xs font-semibold text-violet-200"
                  >
                    Save Name
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-300">Choose Your Animated Co-Host Avatar</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {AVATAR_OPTIONS.map((av) => {
                    const selected = settings.avatarId === av.id;
                    return (
                      <button
                        key={av.id}
                        type="button"
                        onClick={() => void onUpdateSettings({ avatarId: av.id })}
                        className={`p-3 rounded-xl border text-center space-y-2 transition-colors ${
                          selected
                            ? 'bg-violet-600/20 border-violet-500'
                            : 'bg-[#151722] border-white/8 hover:border-white/20'
                        }`}
                      >
                        <div className="flex justify-center">
                          {av.id === 'cyber-live' ? (
                            <AvatarStage avatarId="cyber-live" expression="speaking" botName="" size="sm" />
                          ) : (
                            <img
                              src={av.imageUrl}
                              alt={av.name}
                              className="w-12 h-12 rounded-xl object-cover bg-black"
                            />
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-white truncate">{av.name}</p>
                          <p className="text-[10px] text-slate-400 truncate">{av.role}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div>
                <p className="text-sm text-white font-semibold inline-flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-violet-400" />
                  <span>Connect Your Free AI Key (Gemini / Gemma 4 Free Tier)</span>
                </p>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  For security, API keys are stored strictly on your PC in the local <code className="font-mono-tabular text-slate-200">.env</code> file — never inside your browser. Follow these 3 quick steps:
                </p>
              </div>

              <ol className="space-y-2 text-xs text-slate-300 bg-[#151722] border border-white/8 rounded-xl p-4 list-decimal list-inside">
                <li>
                  Get a free API key from{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-violet-300 hover:text-violet-200 underline inline-flex items-center gap-1"
                  >
                    Google AI Studio <ExternalLink className="w-3 h-3" />
                  </a>{' '}
                  (no credit card required for free tier).
                </li>
                <li>
                  Open the desktop <strong>Bruiser AI Setup Helper</strong> shortcut (or double-click{' '}
                  <code className="font-mono-tabular text-slate-200">Configure-Bruiser-AI.bat</code>) and paste your key — it saves cleanly into <code className="font-mono-tabular text-slate-200">.env</code>.
                </li>
                <li>
                  Restart Bruiser AI (or run local <strong>Ollama</strong> for 100% offline zero-key AI), then click <strong>Re-check Connection</strong> below.
                </li>
              </ol>

              <div className="space-y-2">
                <div className="flex items-center justify-between bg-[#151722] border border-white/8 rounded-xl px-4 py-3 text-xs">
                  <span className="text-slate-200 font-medium">Google Gemini / Gemma 4 (.env)</span>
                  <span
                    className={
                      providerStatus?.geminiConfigured
                        ? 'text-emerald-300 font-semibold inline-flex items-center gap-1'
                        : 'text-amber-300'
                    }
                  >
                    {providerStatus?.geminiConfigured ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Connected & Ready
                      </>
                    ) : (
                      'Not detected yet'
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between bg-[#151722] border border-white/8 rounded-xl px-4 py-3 text-xs">
                  <span className="text-slate-200 font-medium">Local Ollama (Offline Zero-Quota Option)</span>
                  <span className={providerStatus?.ollamaAvailable ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                    {providerStatus?.ollamaAvailable ? 'Detected on localhost:11434' : 'Optional'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void checkProviders()}
                disabled={checkingAi}
                className="px-3.5 py-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-200 inline-flex items-center gap-2"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingAi ? 'animate-spin' : ''}`} />
                <span>Re-check AI Connection</span>
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div>
                <p className="text-sm text-white font-semibold inline-flex items-center gap-2">
                  <Radio className="w-4 h-4 text-emerald-400" />
                  <span>Link Twitch, YouTube & TikTok</span>
                </p>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  You can join any Twitch channel in read-only mode instantly from the left sidebar. For full bot replies, clips, polls, Shield Mode, and shoutouts, create a free OAuth app and paste the exact Redirect URI below:
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-[#151722] border border-white/8 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Twitch Developer App</span>
                    <a
                      href="https://dev.twitch.tv/console/apps"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-violet-300 hover:text-violet-200 inline-flex items-center gap-1"
                    >
                      Open Console <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Status:{' '}
                    <span className={accounts.twitch.connected || accounts.twitch.ircConnected ? 'text-emerald-300 font-semibold' : 'text-slate-300'}>
                      {accounts.twitch.connected
                        ? `Linked (${accounts.twitch.displayName || accounts.twitch.username || accounts.twitch.channel})`
                        : accounts.twitch.ircConnected
                          ? `Read-only (#${accounts.twitch.channel})`
                          : 'Not linked yet'}
                    </span>
                  </p>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 font-mono-tabular text-[10px] text-slate-300 bg-[#0B0C14] border border-white/8 rounded-lg px-2 py-1.5 truncate">
                      {accounts.twitch.callbackUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyValue('twitch-cb', accounts.twitch.callbackUrl)}
                      className="px-2 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-[11px] text-white shrink-0"
                    >
                      {copiedKey === 'twitch-cb' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>

                <div className="bg-[#151722] border border-white/8 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">YouTube OAuth App</span>
                    <a
                      href="https://console.cloud.google.com/apis/credentials"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-violet-300 hover:text-violet-200 inline-flex items-center gap-1"
                    >
                      Open Console <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Status:{' '}
                    <span className={accounts.youtube.connected ? 'text-emerald-300 font-semibold' : 'text-slate-300'}>
                      {accounts.youtube.connected
                        ? `Linked (${accounts.youtube.displayName || accounts.youtube.liveTitle || 'YouTube'})`
                        : 'Optional'}
                    </span>
                  </p>
                  <div className="flex items-center gap-1.5">
                    <code className="flex-1 font-mono-tabular text-[10px] text-slate-300 bg-[#0B0C14] border border-white/8 rounded-lg px-2 py-1.5 truncate">
                      {accounts.youtube.callbackUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyValue('yt-cb', accounts.youtube.callbackUrl)}
                      className="px-2 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-[11px] text-white shrink-0"
                    >
                      {copiedKey === 'yt-cb' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-400">
                Save your Client ID and Secret using the <strong>Bruiser AI Setup Helper</strong>, then click <strong>Link Twitch</strong> or <strong>Link YouTube</strong> in the left sidebar. Tokens stay saved across restarts and updates.
              </p>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <div>
                <p className="text-sm text-white font-semibold inline-flex items-center gap-2">
                  <MonitorPlay className="w-4 h-4 text-violet-400" />
                  <span>Add {activeName} to OBS Studio or Streamlabs</span>
                </p>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Use the 1-click installer if OBS WebSocket is connected, download our ready-made OBS Scene Pack, or copy the Browser Source URLs manually.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleAddOverlayToObs()}
                  disabled={!obsStatus.connected || obsAdding}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <MonitorPlay className="w-3.5 h-3.5" />
                  <span>
                    {obsAdding
                      ? 'Adding to OBS...'
                      : obsStatus.connected
                        ? `1-Click Add to "${obsStatus.currentScene || 'Current Scene'}"`
                        : 'Connect OBS Bridge First'}
                  </span>
                </button>
                <a
                  href="/api/obs/scene-collection"
                  download="Bruiser-AI-OBS-Scene-Collection.json"
                  className="px-4 py-2 rounded-xl bg-[#151722] hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5 text-blue-400" />
                  <span>Download OBS Scene Pack (.json)</span>
                </a>
              </div>

              {obsAddMessage && (
                <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-lg px-3 py-2">
                  {obsAddMessage}
                </p>
              )}

              <div className="space-y-2">
                {[
                  { key: 'stage', label: 'Full Co-Host Stage Overlay (1920×1080 Browser Source)', url: `${origin}/?overlay=all` },
                  { key: 'dock', label: 'OBS / Streamlabs Custom Browser Dock', url: `${origin}/?dock=chat` },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="bg-[#151722] border border-white/8 rounded-xl p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">{item.label}</p>
                      <p className="font-mono-tabular text-[11px] text-slate-400 truncate">{item.url}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyValue(item.key, item.url)}
                      className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      {copiedKey === item.key ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === item.key ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-4">
              <div>
                <p className="text-sm text-white font-semibold inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Launch Checklist — You&apos;re Ready to Stream!</span>
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  You can reopen this guide anytime from the left sidebar under <strong>Setup Guide</strong>.
                </p>
              </div>

              <div className="space-y-2 text-xs">
                {[
                  {
                    label: 'Co-Host Identity',
                    ok: true,
                    detail: `${activeName} (${settings.avatarId})`,
                  },
                  {
                    label: 'AI Engine',
                    ok: aiReady,
                    detail: providerStatus?.geminiConfigured
                      ? 'Gemini / Gemma 4 Free Tier Ready'
                      : providerStatus?.ollamaAvailable
                        ? 'Local Ollama Ready'
                        : 'Add GEMINI_API_KEY via Setup Helper',
                  },
                  {
                    label: 'Streaming Platform',
                    ok: platformReady,
                    detail: accounts.twitch.connected
                      ? `Twitch linked (${accounts.twitch.displayName || accounts.twitch.username || accounts.twitch.channel})`
                      : accounts.twitch.ircConnected
                        ? `Twitch read-only (#${accounts.twitch.channel})`
                        : accounts.youtube.connected
                          ? `YouTube linked (${accounts.youtube.displayName || accounts.youtube.liveTitle || 'YouTube'})`
                          : 'Link in left sidebar anytime',
                  },
                  {
                    label: 'OBS / Streamlabs Bridge',
                    ok: obsStatus.connected,
                    detail: obsStatus.connected
                      ? `Connected (${obsStatus.currentScene || 'Active'})`
                      : 'Optional — connect in OBS Overlays tab',
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between bg-[#151722] border border-white/8 rounded-xl px-4 py-3"
                  >
                    <span className="font-medium text-slate-200">{row.label}</span>
                    <span className={row.ok ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                      {row.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-[#0D0E15] border-t border-white/8 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              void commitBotName();
              void onComplete();
              onOpenOverlaysTab();
            }}
            className="text-xs text-slate-400 hover:text-white"
          >
            Open OBS Editor
          </button>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="px-3.5 py-2 rounded-lg bg-[#151722] hover:bg-white/10 text-xs text-slate-200 font-medium"
              >
                Back
              </button>
            )}
            {step < TOTAL_STEPS ? (
              <button
                type="button"
                onClick={() => {
                  if (step === 1) void commitBotName();
                  setStep((s) => s + 1);
                }}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold"
              >
                Next Step
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void commitBotName();
                  void onComplete();
                }}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                Finish Setup
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
