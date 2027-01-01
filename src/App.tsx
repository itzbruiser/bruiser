import { useCallback, useEffect, useRef, useState } from 'react';
import { Power, AlertCircle } from 'lucide-react';
import { AppUpdateCard } from './components/AppUpdateCard.tsx';
import { AvatarStage } from './components/AvatarStage.tsx';
import { LiveStudioTab } from './components/LiveStudioTab.tsx';
import { ModerationCommandsTab } from './components/ModerationCommandsTab.tsx';
import { ObsOverlaysTab } from './components/ObsOverlaysTab.tsx';
import { ObsOverlayView } from './components/ObsOverlayView.tsx';
import { PersonalityVoiceTab } from './components/PersonalityVoiceTab.tsx';
import { PlatformAccountsPanel } from './components/PlatformAccountsPanel.tsx';
import { ViewersGamesTab } from './components/ViewersGamesTab.tsx';
import type {
  ActiveTrivia,
  AvatarExpression,
  BruiserSettings,
  ChatLogEntry,
  CustomCommand,
  PlatformAccountsStatus,
  ServerWsEvent,
  TwitchStatus,
  UsageLogEntry,
  UsageSummary,
  ViewerProfile,
  ViewerReward,
} from './types/bruiser.ts';

type NavTab = 'studio' | 'personality' | 'viewers' | 'moderation' | 'overlays';

const NAV_TABS: Array<{ id: NavTab; label: string }> = [
  { id: 'studio', label: 'Live Studio' },
  { id: 'personality', label: 'Personality & Voice' },
  { id: 'viewers', label: 'Viewers & Games' },
  { id: 'moderation', label: 'Safety & Commands' },
  { id: 'overlays', label: 'OBS Overlays' },
];

export default function App() {
  const overlayParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('overlay')
      : null;

  if (
    overlayParam === 'all' ||
    overlayParam === 'avatar' ||
    overlayParam === 'subtitles' ||
    overlayParam === 'events'
  ) {
    return <ObsOverlayView mode={overlayParam} />;
  }

  return <StreamerDashboard />;
}

function StreamerDashboard() {
  const [activeTab, setActiveTab] = useState<NavTab>('studio');
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [settings, setSettings] = useState<BruiserSettings | null>(null);
  const [accounts, setAccounts] = useState<PlatformAccountsStatus | null>(null);
  const [chatLogs, setChatLogs] = useState<ChatLogEntry[]>([]);
  const [commands, setCommands] = useState<CustomCommand[]>([]);
  const [viewers, setViewers] = useState<ViewerProfile[]>([]);
  const [rewards, setRewards] = useState<ViewerReward[]>([]);
  const [usage, setUsage] = useState<UsageSummary>({
    totalRequests: 0,
    successfulRequests: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    avgLatencyMs: 0,
  });
  const [usageLogs, setUsageLogs] = useState<UsageLogEntry[]>([]);
  const [activeTrivia, setActiveTrivia] = useState<ActiveTrivia | null>(null);
  const [avatarExpression, setAvatarExpression] = useState<AvatarExpression>('idle');
  const [latestSubtitle, setLatestSubtitle] = useState<string>('');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);

  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastSpeechAtRef = useRef<number>(0);
  const refreshTimerRef = useRef<number | null>(null);
  const refreshInFlightRef = useRef(false);

  const playAudioClip = useCallback((base64: string, mimeType: string) => {
    if (!audioEnabledRef.current) return;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.onended = null;
      activeAudioRef.current.onerror = null;
      activeAudioRef.current.src = '';
      activeAudioRef.current = null;
    }
    const audio = new Audio(`data:${mimeType};base64,${base64}`);
    activeAudioRef.current = audio;
    setIsSpeakingAudio(true);
    const done = () => {
      if (activeAudioRef.current === audio) {
        activeAudioRef.current = null;
      }
      setIsSpeakingAudio(false);
    };
    audio.onended = done;
    audio.onerror = done;
    void audio.play().catch(done);
  }, []);

  const speakBrowserTts = useCallback((text: string) => {
    if (!audioEnabledRef.current) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const now = Date.now();
    // Avoid rapid cancel/speak bursts that lock Chromium speechSynthesis on Windows
    if (window.speechSynthesis.speaking && now - lastSpeechAtRef.current < 2500) {
      return;
    }
    lastSpeechAtRef.current = now;
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.03;
      const safetyTimer = window.setTimeout(() => setIsSpeakingAudio(false), 12000);
      utterance.onstart = () => setIsSpeakingAudio(true);
      utterance.onend = () => {
        window.clearTimeout(safetyTimer);
        setIsSpeakingAudio(false);
      };
      utterance.onerror = () => {
        window.clearTimeout(safetyTimer);
        setIsSpeakingAudio(false);
      };
      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeakingAudio(false);
    }
  }, []);

  const refreshViewersAndCommandsNow = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const [vRes, cRes, rRes, uRes] = await Promise.all([
        fetch('/api/viewers'),
        fetch('/api/commands'),
        fetch('/api/rewards'),
        fetch('/api/usage'),
      ]);
      if (vRes.ok) setViewers((await vRes.json()) as ViewerProfile[]);
      if (cRes.ok) setCommands((await cRes.json()) as CustomCommand[]);
      if (rRes.ok) setRewards((await rRes.json()) as ViewerReward[]);
      if (uRes.ok) {
        const uData = (await uRes.json()) as { summary: UsageSummary; logs: UsageLogEntry[] };
        setUsage(uData.summary);
        setUsageLogs(uData.logs);
      }
    } finally {
      refreshInFlightRef.current = false;
    }
  }, []);

  const refreshViewersAndCommands = useCallback(() => {
    if (refreshTimerRef.current !== null) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshViewersAndCommandsNow();
    }, 1500);
  }, [refreshViewersAndCommandsNow]);

  useEffect(() => {
    const loadBootstrap = async () => {
      try {
        const res = await fetch('/api/bootstrap');
        if (!res.ok) throw new Error('Failed to load studio state');
        const data = (await res.json()) as {
          settings: BruiserSettings;
          twitch: TwitchStatus;
          accounts: PlatformAccountsStatus;
          chatLogs: ChatLogEntry[];
          commands: CustomCommand[];
          viewers: ViewerProfile[];
          rewards: ViewerReward[];
          usage: UsageSummary;
          usageLogs: UsageLogEntry[];
          activeTrivia: ActiveTrivia | null;
          avatarExpression: AvatarExpression;
        };
        setSettings(data.settings);
        setAccounts(data.accounts);
        setChatLogs(data.chatLogs);
        setCommands(data.commands);
        setViewers(data.viewers);
        setRewards(data.rewards);
        setUsage(data.usage);
        setUsageLogs(data.usageLogs);
        setActiveTrivia(data.activeTrivia);
        setAvatarExpression(data.avatarExpression);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to connect to Bruiser backend');
      } finally {
        setLoading(false);
      }
    };

    void loadBootstrap();
  }, []);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connectWs = () => {
      if (unmounted) return;
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as ServerWsEvent;
          switch (payload.type) {
            case 'state:sync':
              setSettings(payload.settings);
              setAccounts(payload.accounts);
              setUsage(payload.usage);
              setAvatarExpression(payload.avatarExpression);
              setActiveTrivia(payload.activeTrivia);
              break;
            case 'settings:updated':
              setSettings(payload.settings);
              break;
            case 'accounts:status':
              setAccounts(payload.accounts);
              break;
            case 'twitch:status':
              setAccounts((prev) => (prev ? { ...prev, twitch: payload.twitch } : prev));
              break;
            case 'chat:message':
              setChatLogs((prev) => {
                if (prev.some((m) => m.id === payload.entry.id)) return prev;
                return [...prev.slice(-119), payload.entry];
              });
              void refreshViewersAndCommands();
              break;
            case 'avatar:state':
              setAvatarExpression(payload.expression);
              if (payload.speakingText) setLatestSubtitle(payload.speakingText);
              break;
            case 'tts:audio':
              setLatestSubtitle(payload.text);
              setAvatarExpression(payload.expression);
              playAudioClip(payload.audioBase64, payload.mimeType);
              break;
            case 'tts:speak':
              setLatestSubtitle(payload.text);
              setAvatarExpression(payload.expression);
              speakBrowserTts(payload.text);
              break;
            case 'usage:updated':
              setUsage(payload.usage);
              void refreshViewersAndCommands();
              break;
            case 'trivia:updated':
              setActiveTrivia(payload.trivia);
              void refreshViewersAndCommands();
              break;
            case 'ai:error':
              setErrorBanner(payload.message);
              break;
            default:
              break;
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onclose = () => {
        if (!unmounted) {
          reconnectTimer = window.setTimeout(connectWs, 2500);
        }
      };
    };

    connectWs();
    return () => {
      unmounted = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
      ws?.close();
    };
  }, [playAudioClip, refreshViewersAndCommands, speakBrowserTts]);

  const handleUpdateSettings = async (patch: Partial<BruiserSettings>) => {
    setErrorBanner(null);
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      setSettings((await res.json()) as BruiserSettings);
    }
  };

  const handleSendMessage = async (payload: {
    author: string;
    role: ViewerProfile['role'];
    text: string;
  }) => {
    setErrorBanner(null);
    const res = await fetch('/api/chat/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to send message');
    }
  };

  const handleClearChat = async () => {
    await fetch('/api/chat', { method: 'DELETE' });
    setChatLogs([]);
  };

  const handleStartTrivia = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/trivia', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to generate trivia question');
    }
  };

  const handleTriggerEvent = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/event', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to trigger stream event');
    }
  };

  const handleTestVoice = async (text?: string) => {
    setErrorBanner(null);
    const res = await fetch('/api/tts/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to synthesize Gemini voice');
    }
  };

  const handlePreviewExpression = async (expr: AvatarExpression) => {
    setAvatarExpression(expr);
    if (expr !== 'idle') {
      await fetch('/api/overlay/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Expression Preview: ${expr}`,
          detail: `Bruiser switched to ${expr} mode.`,
          kind: 'event',
        }),
      });
    }
  };

  const handleUpdateViewer = async (viewer: ViewerProfile, notes: string, points: number) => {
    const res = await fetch(`/api/viewers/${viewer.platform}/${encodeURIComponent(viewer.userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes, points }),
    });
    if (res.ok) {
      await refreshViewersAndCommands();
    }
  };

  const handleCreateReward = async (reward: {
    title: string;
    cost: number;
    description: string;
    type: ViewerReward['type'];
  }) => {
    const res = await fetch('/api/rewards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reward),
    });
    if (res.ok) {
      await refreshViewersAndCommands();
    }
  };

  const handleDeleteReward = async (id: number) => {
    await fetch(`/api/rewards/${id}`, { method: 'DELETE' });
    await refreshViewersAndCommands();
  };

  const handleSaveCommand = async (cmd: {
    name: string;
    response: string;
    cooldownSec: number;
  }) => {
    const res = await fetch('/api/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    });
    if (res.ok) {
      await refreshViewersAndCommands();
    }
  };

  const handleDeleteCommand = async (name: string) => {
    await fetch(`/api/commands/${encodeURIComponent(name)}`, { method: 'DELETE' });
    await refreshViewersAndCommands();
  };

  const handleTestOverlay = async () => {
    await fetch('/api/overlay/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'OBS Overlay Signal Verified',
        detail: 'Bruiser AI avatar, subtitles, and interaction alerts are live.',
        kind: 'event',
      }),
    });
  };

  if (loading || !settings || !accounts) {
    return (
      <div className="min-h-screen bg-[#09090E] flex items-center justify-center p-8">
        <div className="w-full max-w-4xl space-y-4">
          <div className="h-12 bg-[#11121A] rounded-xl animate-pulse" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 h-96 bg-[#11121A] rounded-2xl animate-pulse" />
            <div className="lg:col-span-8 h-96 bg-[#11121A] rounded-2xl animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  const aiIsLive = settings.aiEnabled && !settings.emergencyMuted;

  return (
    <div className="min-h-screen bg-[#09090E] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-white/8 bg-[#0D0E15]/95 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Bruiser AI
          </span>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 overflow-x-auto">
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'text-white border-violet-500'
                      : 'text-slate-400 border-transparent hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Control */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() =>
                void handleUpdateSettings({
                  aiEnabled: !aiIsLive,
                  emergencyMuted: false,
                })
              }
              className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition-colors ${
                aiIsLive
                  ? 'bg-violet-600 hover:bg-violet-500 text-white'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{aiIsLive ? 'AI Active' : 'AI Paused'}</span>
            </button>
          </div>
        </div>

        {/* Mobile Nav Row */}
        <div className="md:hidden px-4 pb-3 flex items-center gap-4 overflow-x-auto">
          {NAV_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                activeTab === tab.id ? 'text-violet-300' : 'text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Studio Shell */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        {errorBanner && (
          <div
            role="alert"
            className="mb-6 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-rose-300 hover:text-white font-medium whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Studio Rail */}
          <aside className="lg:col-span-3 space-y-6">
            <div className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
              <AvatarStage
                avatarId={settings.avatarId}
                expression={avatarExpression}
                botName={settings.botName}
                size="lg"
                isSpeakingAudio={isSpeakingAudio}
              />

              {latestSubtitle && (
                <p className="text-xs text-slate-300 text-center leading-relaxed border-t border-white/8 pt-4">
                  “{latestSubtitle}”
                </p>
              )}

              <div className="grid grid-cols-2 gap-3 pt-4 border-t border-white/8 text-xs">
                <div>
                  <p className="text-slate-400">AI Replies</p>
                  <p className="font-mono-tabular text-base font-semibold text-white mt-0.5">
                    {usage.successfulRequests}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Total Tokens</p>
                  <p className="font-mono-tabular text-base font-semibold text-violet-300 mt-0.5">
                    {usage.totalTokens}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Avg Latency</p>
                  <p className="font-mono-tabular text-base font-semibold text-blue-300 mt-0.5">
                    {usage.avgLatencyMs}ms
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Viewers</p>
                  <p className="font-mono-tabular text-base font-semibold text-white mt-0.5">
                    {viewers.length}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-[#11121A] border border-white/8 rounded-2xl p-6">
              <PlatformAccountsPanel
                accounts={accounts}
                settings={settings}
                onAccountsChange={setAccounts}
                onUpdateSettings={handleUpdateSettings}
              />
            </div>

            <AppUpdateCard />
          </aside>

          {/* Main Workspace Area */}
          <div className="lg:col-span-9 min-w-0">
            {activeTab === 'studio' && (
              <LiveStudioTab
                settings={settings}
                chatLogs={chatLogs}
                activeTrivia={activeTrivia}
                audioEnabled={audioEnabled}
                onToggleAudio={() => setAudioEnabled((prev) => !prev)}
                onClearChat={handleClearChat}
                onStartTrivia={handleStartTrivia}
                onTriggerEvent={handleTriggerEvent}
                onSendMessage={handleSendMessage}
              />
            )}

            {activeTab === 'personality' && (
              <PersonalityVoiceTab
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onTestVoice={handleTestVoice}
                onPreviewExpression={handlePreviewExpression}
              />
            )}

            {activeTab === 'viewers' && (
              <ViewersGamesTab
                settings={settings}
                viewers={viewers}
                rewards={rewards}
                activeTrivia={activeTrivia}
                onUpdateSettings={handleUpdateSettings}
                onUpdateViewer={handleUpdateViewer}
                onCreateReward={handleCreateReward}
                onDeleteReward={handleDeleteReward}
                onStartTrivia={handleStartTrivia}
                onTriggerEvent={handleTriggerEvent}
              />
            )}

            {activeTab === 'moderation' && (
              <ModerationCommandsTab
                settings={settings}
                commands={commands}
                usage={usage}
                usageLogs={usageLogs}
                onUpdateSettings={handleUpdateSettings}
                onSaveCommand={handleSaveCommand}
                onDeleteCommand={handleDeleteCommand}
              />
            )}

            {activeTab === 'overlays' && (
              <ObsOverlaysTab
                settings={settings}
                expression={avatarExpression}
                onTestOverlay={handleTestOverlay}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
