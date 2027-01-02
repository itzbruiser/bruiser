import { useCallback, useEffect, useRef, useState } from 'react';
import { Power, AlertCircle, Radio, Sparkles, Award } from 'lucide-react';
import {
  DEFAULT_OVERLAY_LAYOUTS,
  getBrowserVoiceParams,
  shouldPlayAudioOnTarget,
} from '../server/utils/logic.ts';
import { AppUpdateCard } from './components/AppUpdateCard.tsx';
import { AvatarStage } from './components/AvatarStage.tsx';
import { LiveStudioTab } from './components/LiveStudioTab.tsx';
import { ModerationCommandsTab } from './components/ModerationCommandsTab.tsx';
import { ObsDockView } from './components/ObsDockView.tsx';
import { ObsOverlaysTab } from './components/ObsOverlaysTab.tsx';
import { ObsOverlayView } from './components/ObsOverlayView.tsx';
import { OnboardingWizardModal } from './components/OnboardingWizardModal.tsx';
import { PersonalityVoiceTab } from './components/PersonalityVoiceTab.tsx';
import { PlatformAccountsPanel } from './components/PlatformAccountsPanel.tsx';
import { StreamRecapModal } from './components/StreamRecapModal.tsx';
import { ViewersGamesTab } from './components/ViewersGamesTab.tsx';
import { playSfxEvent } from './utils/sfx.ts';
import type {
  ActiveBossRaid,
  ActiveChallenge,
  ActiveGiveaway,
  ActiveHeist,
  ActivePoll,
  ActivePrediction,
  ActiveScramble,
  ActiveTrivia,
  AutomationRule,
  AvatarExpression,
  BruiserSettings,
  ChatLogEntry,
  CreatedClip,
  CustomCommand,
  CustomSoundEffect,
  DiscordWebhookStatus,
  ObsBridgeStatus,
  ObsBridgeType,
  ObsSceneRule,
  OverlayLayout,
  PacingStatus,
  PendingModReply,
  PlatformAccountsStatus,
  PlatformId,
  ScheduledTimer,
  ServerWsEvent,
  SongRequestItem,
  StreamCounter,
  StreamGoal,
  StreamGoalType,
  StreamLiveStatus,
  StreamQuote,
  TwitchRewardMapping,
  UsageLogEntry,
  UsageSummary,
  ViewerProfile,
  ViewerReward,
} from './types/bruiser.ts';

type NavTab = 'studio' | 'personality' | 'viewers' | 'moderation' | 'overlays';

const NAV_TABS: Array<{ id: NavTab; label: string }> = [
  { id: 'studio', label: 'Live Studio' },
  { id: 'personality', label: 'Personality & Voice' },
  { id: 'viewers', label: 'Community & Games' },
  { id: 'moderation', label: 'Safety & Tools' },
  { id: 'overlays', label: 'OBS & Overlays' },
];

const DEFAULT_OBS_STATUS: ObsBridgeStatus = {
  type: 'obs',
  connected: false,
  streaming: false,
  recording: false,
  replayBufferActive: false,
  currentScene: '',
  scenes: [],
  inputs: [],
  host: '127.0.0.1',
  port: 4455,
  hasPassword: false,
  error: null,
};

export default function App() {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const overlayParam = params?.get('overlay') ?? null;
  const dockParam = params?.get('dock') ?? null;

  if (dockParam === 'chat') {
    return <ObsDockView />;
  }

  if (
    overlayParam === 'all' ||
    overlayParam === 'avatar' ||
    overlayParam === 'subtitles' ||
    overlayParam === 'events' ||
    overlayParam === 'poll' ||
    overlayParam === 'counters' ||
    overlayParam === 'goals' ||
    overlayParam === 'nowplaying'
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
  const [timers, setTimers] = useState<ScheduledTimer[]>([]);
  const [clips, setClips] = useState<CreatedClip[]>([]);
  const [streamStatus, setStreamStatus] = useState<StreamLiveStatus | null>(null);
  const [pacing, setPacing] = useState<PacingStatus | null>(null);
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
  const [activePoll, setActivePoll] = useState<ActivePoll | null>(null);
  const [activeScramble, setActiveScramble] = useState<ActiveScramble | null>(null);
  const [activeBoss, setActiveBoss] = useState<ActiveBossRaid | null>(null);
  const [activePrediction, setActivePrediction] = useState<ActivePrediction | null>(null);
  const [activeGiveaway, setActiveGiveaway] = useState<ActiveGiveaway | null>(null);
  const [activeHeist, setActiveHeist] = useState<ActiveHeist | null>(null);
  const [activeChallenge, setActiveChallenge] = useState<ActiveChallenge | null>(null);
  const [quotes, setQuotes] = useState<StreamQuote[]>([]);
  const [counters, setCounters] = useState<StreamCounter[]>([]);
  const [goals, setGoals] = useState<StreamGoal[]>([]);
  const [songs, setSongs] = useState<SongRequestItem[]>([]);
  const [automations, setAutomations] = useState<AutomationRule[]>([]);
  const [discordStatus, setDiscordStatus] = useState<DiscordWebhookStatus>({
    configured: false,
    notifyGoLive: false,
    notifyClips: false,
    notifyRecap: false,
  });
  const [pendingModReplies, setPendingModReplies] = useState<PendingModReply[]>([]);
  const [layouts, setLayouts] = useState<OverlayLayout[]>(DEFAULT_OVERLAY_LAYOUTS);
  const [activeLayout, setActiveLayout] = useState<OverlayLayout>(DEFAULT_OVERLAY_LAYOUTS[0]);
  const [obsStatus, setObsStatus] = useState<ObsBridgeStatus>(DEFAULT_OBS_STATUS);
  const [obsRules, setObsRules] = useState<ObsSceneRule[]>([]);
  const [customSfx, setCustomSfx] = useState<CustomSoundEffect[]>([]);
  const [rewardMappings, setRewardMappings] = useState<TwitchRewardMapping[]>([]);
  const [webhookToken, setWebhookToken] = useState<string>('');
  const [avatarExpression, setAvatarExpression] = useState<AvatarExpression>('idle');
  const [latestSubtitle, setLatestSubtitle] = useState<string>('');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showRecap, setShowRecap] = useState(false);

  const audioEnabledRef = useRef(audioEnabled);
  audioEnabledRef.current = audioEnabled;
  const settingsRef = useRef<BruiserSettings | null>(null);
  settingsRef.current = settings;

  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioLevelRafRef = useRef<number | null>(null);
  const lastSpeechAtRef = useRef<number>(0);
  const refreshTimerRef = useRef<number | null>(null);
  const refreshInFlightRef = useRef(false);

  const studioCanPlayAudio = useCallback(
    (
      eventAudience?: BruiserSettings['audioOutputTarget'],
      privateStreamerOnly?: boolean,
    ) => {
      if (!audioEnabledRef.current) return false;
      return shouldPlayAudioOnTarget({
        target: eventAudience || settingsRef.current?.audioOutputTarget,
        surface: 'studio',
        privateStreamerOnly,
      });
    },
    [],
  );

  const stopAudioLevelMeter = useCallback(() => {
    if (audioLevelRafRef.current !== null) {
      window.cancelAnimationFrame(audioLevelRafRef.current);
      audioLevelRafRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const playAudioClip = useCallback(
    (
      base64: string,
      mimeType: string,
      eventAudience?: BruiserSettings['audioOutputTarget'],
      privateStreamerOnly?: boolean,
    ) => {
      if (!studioCanPlayAudio(eventAudience, privateStreamerOnly)) return;
      stopAudioLevelMeter();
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

      // Attach Web Audio AnalyserNode for live avatar lip-sync & volume bounce
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          if (!audioCtxRef.current) {
            audioCtxRef.current = new AudioCtx();
          }
          const ctx = audioCtxRef.current;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }
          const source = ctx.createMediaElementSource(audio);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          analyser.connect(ctx.destination);
          const buf = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (activeAudioRef.current !== audio) return;
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i += 1) {
              const v = (buf[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.min(1, Math.sqrt(sum / buf.length) * 3.4);
            setAudioLevel(rms);
            audioLevelRafRef.current = window.requestAnimationFrame(tick);
          };
          audioLevelRafRef.current = window.requestAnimationFrame(tick);
        }
      } catch {
        // Fallback smoothly if AudioContext is unavailable
      }

      const done = () => {
        if (activeAudioRef.current === audio) {
          activeAudioRef.current = null;
        }
        stopAudioLevelMeter();
        setIsSpeakingAudio(false);
      };
      audio.onended = done;
      audio.onerror = done;
      void audio.play().catch(done);
    },
    [stopAudioLevelMeter, studioCanPlayAudio],
  );

  const speakBrowserTts = useCallback(
    (
      text: string,
      eventAudience?: BruiserSettings['audioOutputTarget'],
      privateStreamerOnly?: boolean,
    ) => {
      if (!studioCanPlayAudio(eventAudience, privateStreamerOnly)) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      const now = Date.now();
      if (window.speechSynthesis.speaking && now - lastSpeechAtRef.current < 2500) {
        return;
      }
      lastSpeechAtRef.current = now;
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
        const utterance = new SpeechSynthesisUtterance(text);
        const voiceParams = getBrowserVoiceParams(
          settingsRef.current?.ttsVoice || 'Fenrir',
          settingsRef.current?.ttsStyle || '',
        );
        utterance.rate = voiceParams.rate;
        utterance.pitch = voiceParams.pitch;
        const availableVoices = window.speechSynthesis.getVoices();
        if (availableVoices.length > 0) {
          const enVoices = availableVoices.filter((v) => v.lang.toLowerCase().startsWith('en'));
          const pool = enVoices.length > 0 ? enVoices : availableVoices;
          const matched = pool.find((v) =>
            voiceParams.preferredVoiceHints.some((kw) => v.name.toLowerCase().includes(kw)),
          );
          if (matched) {
            utterance.voice = matched;
          }
        }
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
    },
    [studioCanPlayAudio],
  );

  const refreshDataNow = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    try {
      const [vRes, cRes, rRes, tRes, uRes] = await Promise.all([
        fetch('/api/viewers'),
        fetch('/api/commands'),
        fetch('/api/rewards'),
        fetch('/api/timers'),
        fetch('/api/usage'),
      ]);
      if (vRes.ok) setViewers((await vRes.json()) as ViewerProfile[]);
      if (cRes.ok) setCommands((await cRes.json()) as CustomCommand[]);
      if (rRes.ok) setRewards((await rRes.json()) as ViewerReward[]);
      if (tRes.ok) setTimers((await tRes.json()) as ScheduledTimer[]);
      if (uRes.ok) {
        const uData = (await uRes.json()) as { summary: UsageSummary; logs: UsageLogEntry[] };
        setUsage(uData.summary);
        setUsageLogs(uData.logs);
      }
    } finally {
      refreshInFlightRef.current = false;
    }
  }, []);

  const refreshDataDebounced = useCallback(() => {
    if (refreshTimerRef.current !== null) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshDataNow();
    }, 1200);
  }, [refreshDataNow]);

  useEffect(() => {
    const loadBootstrap = async () => {
      try {
        const res = await fetch('/api/bootstrap');
        if (!res.ok) throw new Error('Failed to load studio state');
        const data = (await res.json()) as {
          settings: BruiserSettings;
          accounts: PlatformAccountsStatus;
          chatLogs: ChatLogEntry[];
          commands: CustomCommand[];
          viewers: ViewerProfile[];
          rewards: ViewerReward[];
          timers: ScheduledTimer[];
          clips?: CreatedClip[];
          usage: UsageSummary;
          usageLogs: UsageLogEntry[];
          activeTrivia: ActiveTrivia | null;
          activePoll?: ActivePoll | null;
          activeScramble?: ActiveScramble | null;
          activeBoss?: ActiveBossRaid | null;
          activePrediction?: ActivePrediction | null;
          activeGiveaway?: ActiveGiveaway | null;
          activeHeist?: ActiveHeist | null;
          activeChallenge?: ActiveChallenge | null;
          quotes?: StreamQuote[];
          counters?: StreamCounter[];
          goals?: StreamGoal[];
          songs?: SongRequestItem[];
          automations?: AutomationRule[];
          discordStatus?: DiscordWebhookStatus;
          pendingModReplies?: PendingModReply[];
          avatarExpression: AvatarExpression;
          streamStatus?: StreamLiveStatus;
          pacing?: PacingStatus;
          layouts?: OverlayLayout[];
          activeLayout?: OverlayLayout;
          obsStatus?: ObsBridgeStatus;
          obsRules?: ObsSceneRule[];
          customSfx?: CustomSoundEffect[];
          rewardMappings?: TwitchRewardMapping[];
          webhookToken?: string;
        };
        setSettings(data.settings);
        setAccounts(data.accounts);
        setChatLogs(data.chatLogs);
        setCommands(data.commands);
        setViewers(data.viewers);
        setRewards(data.rewards);
        setTimers(data.timers || []);
        setClips(data.clips || []);
        setUsage(data.usage);
        setUsageLogs(data.usageLogs);
        setActiveTrivia(data.activeTrivia);
        setActivePoll(data.activePoll ?? null);
        setActiveScramble(data.activeScramble ?? null);
        setActiveBoss(data.activeBoss ?? null);
        setActivePrediction(data.activePrediction ?? null);
        setActiveGiveaway(data.activeGiveaway ?? null);
        setActiveHeist(data.activeHeist ?? null);
        setActiveChallenge(data.activeChallenge ?? null);
        if (data.quotes) setQuotes(data.quotes);
        if (data.counters) setCounters(data.counters);
        if (data.goals) setGoals(data.goals);
        if (data.songs) setSongs(data.songs);
        if (data.automations) setAutomations(data.automations);
        if (data.discordStatus) setDiscordStatus(data.discordStatus);
        setPendingModReplies(data.pendingModReplies ?? []);
        setAvatarExpression(data.avatarExpression);
        if (data.streamStatus) setStreamStatus(data.streamStatus);
        if (data.pacing) setPacing(data.pacing);
        if (data.layouts && data.layouts.length > 0) setLayouts(data.layouts);
        if (data.activeLayout) setActiveLayout(data.activeLayout);
        if (data.obsStatus) setObsStatus(data.obsStatus);
        if (data.obsRules) setObsRules(data.obsRules);
        if (data.customSfx) setCustomSfx(data.customSfx);
        if (data.rewardMappings) setRewardMappings(data.rewardMappings);
        if (data.webhookToken) setWebhookToken(data.webhookToken);
        if (!data.settings.onboardingCompleted) {
          setShowOnboarding(true);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to connect to Bruiser backend');
      } finally {
        setLoading(false);
      }
    };

    void loadBootstrap();
  }, []);

  // Refresh secondary tables lazily when switching to tabs that display them
  useEffect(() => {
    if (activeTab === 'viewers' || activeTab === 'moderation') {
      void refreshDataNow();
    }
  }, [activeTab, refreshDataNow]);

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
              setActivePoll(payload.activePoll ?? null);
              setActiveScramble(payload.activeScramble ?? null);
              setActiveBoss(payload.activeBoss ?? null);
              setActivePrediction(payload.activePrediction ?? null);
              setActiveGiveaway(payload.activeGiveaway ?? null);
              setActiveHeist(payload.activeHeist ?? null);
              setActiveChallenge(payload.activeChallenge ?? null);
              if (payload.counters) setCounters(payload.counters);
              if (payload.goals) setGoals(payload.goals);
              if (payload.songs) setSongs(payload.songs);
              setPendingModReplies(payload.pendingModReplies ?? []);
              if (payload.streamStatus) setStreamStatus(payload.streamStatus);
              if (payload.pacing) setPacing(payload.pacing);
              if (payload.obsStatus) setObsStatus(payload.obsStatus);
              if (payload.activeLayout) setActiveLayout(payload.activeLayout);
              if (payload.layouts && payload.layouts.length > 0) setLayouts(payload.layouts);
              break;
            case 'settings:updated':
              setSettings(payload.settings);
              break;
            case 'accounts:status':
              setAccounts(payload.accounts);
              break;
            case 'layout:updated':
              setActiveLayout(payload.activeLayout);
              setLayouts(payload.layouts);
              break;
            case 'obs:status':
              setObsStatus(payload.status);
              break;
            case 'stream:status':
              setStreamStatus(payload.status);
              if (
                payload.status.justEnded &&
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                try {
                  new Notification('Bruiser AI — Stream Ended', {
                    body: 'Your stream went offline. View your stream recap or pause Bruiser AI when finished.',
                  });
                } catch {
                  // Ignore notification errors
                }
              }
              break;
            case 'pacing:updated':
              setPacing(payload.pacing);
              break;
            case 'clip:created':
              setClips((prev) => [payload.clip, ...prev.filter((c) => c.id !== payload.clip.id)].slice(0, 25));
              break;
            case 'chat:message':
              setChatLogs((prev) => {
                if (prev.some((m) => m.id === payload.entry.id)) return prev;
                return [...prev.slice(-119), payload.entry];
              });
              break;
            case 'avatar:state':
              setAvatarExpression(payload.expression);
              if (payload.speakingText) setLatestSubtitle(payload.speakingText);
              break;
            case 'tts:audio':
              setLatestSubtitle(payload.text);
              setAvatarExpression(payload.expression);
              playAudioClip(
                payload.audioBase64,
                payload.mimeType,
                payload.audience,
                payload.privateStreamerOnly,
              );
              break;
            case 'tts:speak':
              setLatestSubtitle(payload.text);
              setAvatarExpression(payload.expression);
              speakBrowserTts(
                payload.text,
                payload.audience,
                payload.privateStreamerOnly,
              );
              break;
            case 'sfx:play':
              if (studioCanPlayAudio()) {
                playSfxEvent(payload.sfxId, payload.dataUrl);
              }
              break;
            case 'usage:updated':
              setUsage(payload.usage);
              refreshDataDebounced();
              break;
            case 'trivia:updated':
              setActiveTrivia(payload.trivia);
              refreshDataDebounced();
              break;
            case 'poll:updated':
              setActivePoll(payload.poll);
              break;
            case 'scramble:updated':
              setActiveScramble(payload.scramble);
              refreshDataDebounced();
              break;
            case 'boss:updated':
              setActiveBoss(payload.boss);
              refreshDataDebounced();
              break;
            case 'prediction:updated':
              setActivePrediction(payload.prediction);
              refreshDataDebounced();
              break;
            case 'giveaway:updated':
              setActiveGiveaway(payload.giveaway);
              break;
            case 'heist:updated':
              setActiveHeist(payload.heist);
              refreshDataDebounced();
              break;
            case 'challenge:updated':
              setActiveChallenge(payload.challenge);
              refreshDataDebounced();
              break;
            case 'counters:updated':
              setCounters(payload.counters);
              break;
            case 'goals:updated':
              setGoals(payload.goals);
              break;
            case 'songs:updated':
              setSongs(payload.songs);
              break;
            case 'modqueue:updated':
              setPendingModReplies(payload.items);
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
      stopAudioLevelMeter();
      ws?.close();
    };
  }, [playAudioClip, refreshDataDebounced, speakBrowserTts, stopAudioLevelMeter, studioCanPlayAudio]);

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

  const handleSyncTwitchChannel = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/twitch/sync-channel', { method: 'POST' });
    const data = (await res.json()) as { settings?: BruiserSettings; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to sync Twitch channel info');
      return;
    }
    if (data.settings) setSettings(data.settings);
  };

  const handleSendMessage = async (payload: {
    author: string;
    role: ViewerProfile['role'];
    text: string;
    platform?: PlatformId;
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

  const handleSayAsBruiser = async (payload: {
    text: string;
    expression: AvatarExpression;
    broadcastToChat: boolean;
  }) => {
    setErrorBanner(null);
    const res = await fetch('/api/chat/say', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to speak as Bruiser');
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

  const handleSendTriviaHint = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/trivia/hint', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to send trivia hint');
    }
  };

  const handleEndTrivia = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/trivia/end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reveal: true }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to end trivia round');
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

  const handleCreateClip = async (source: 'studio' | 'voice' = 'studio'): Promise<CreatedClip | null> => {
    setErrorBanner(null);
    const res = await fetch('/api/twitch/clip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestedBy: 'Streamer', source }),
    });
    const data = (await res.json()) as { ok?: boolean; clip?: CreatedClip; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to create Twitch clip.');
      return null;
    }
    if (data.clip) {
      setClips((prev) => [data.clip!, ...prev.filter((c) => c.id !== data.clip!.id)].slice(0, 20));
      return data.clip;
    }
    return null;
  };

  const handleDismissStreamEnded = async () => {
    const res = await fetch('/api/stream/ack-ended', { method: 'POST' });
    if (res.ok) {
      setStreamStatus((await res.json()) as StreamLiveStatus);
    } else if (streamStatus) {
      setStreamStatus({ ...streamStatus, justEnded: false });
    }
  };

  const handleStopServer = async () => {
    const res = await fetch('/api/system/shutdown', {
      method: 'POST',
      headers: { 'X-Requested-With': 'bruiser-tray' },
    });
    if (res.ok) {
      setErrorBanner('Bruiser AI server is shutting down cleanly. You can close this browser tab.');
    } else {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setErrorBanner(data.error || 'Unable to stop server from this browser.');
    }
  };

  const handleTestVoice = async (
    text?: string,
  ): Promise<{ engine: 'gemini' | 'browser'; voice: string } | void> => {
    setErrorBanner(null);
    const res = await fetch('/api/tts/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = (await res.json()) as {
      fallback?: string;
      audioBase64?: string;
      error?: string;
    };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to synthesize voice');
      return;
    }
    return {
      engine: data.fallback === 'browser' ? 'browser' : 'gemini',
      voice: settings?.ttsVoice || 'Fenrir',
    };
  };

  const handlePreviewExpression = async (expr: AvatarExpression) => {
    setAvatarExpression(expr);
    await fetch('/api/overlay/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: `Expression Preview: ${expr}`,
        detail: `${settings?.botName || 'Bruiser'} switched to ${expr} mode.`,
        kind: 'event',
        expression: expr,
      }),
    });
  };

  const handleUpdateViewer = async (viewer: ViewerProfile, notes: string, points: number) => {
    const res = await fetch(`/api/viewers/${viewer.platform}/${encodeURIComponent(viewer.userId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes, points }),
    });
    if (res.ok) {
      await refreshDataNow();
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
      await refreshDataNow();
    }
  };

  const handleUpdateReward = async (
    id: number,
    patch: Partial<Omit<ViewerReward, 'id' | 'redemptions'>>,
  ) => {
    const res = await fetch(`/api/rewards/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await refreshDataNow();
    }
  };

  const handleDeleteReward = async (id: number) => {
    await fetch(`/api/rewards/${id}`, { method: 'DELETE' });
    await refreshDataNow();
  };

  const handleSaveCommand = async (cmd: {
    name: string;
    response: string;
    cooldownSec: number;
    enabled?: boolean;
  }) => {
    const res = await fetch('/api/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    });
    if (res.ok) {
      await refreshDataNow();
    }
  };

  const handleDeleteCommand = async (name: string) => {
    await fetch(`/api/commands/${encodeURIComponent(name)}`, { method: 'DELETE' });
    await refreshDataNow();
  };

  const handleCreateTimer = async (timer: {
    name: string;
    message: string;
    intervalMin: number;
    minChatLines: number;
  }) => {
    const res = await fetch('/api/timers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(timer),
    });
    if (res.ok) {
      await refreshDataNow();
    }
  };

  const handleUpdateTimer = async (
    id: number,
    patch: Partial<Omit<ScheduledTimer, 'id' | 'lastTriggeredAt'>>,
  ) => {
    const res = await fetch(`/api/timers/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await refreshDataNow();
    }
  };

  const handleDeleteTimer = async (id: number) => {
    await fetch(`/api/timers/${id}`, { method: 'DELETE' });
    await refreshDataNow();
  };

  const handleTestOverlay = async () => {
    await fetch('/api/overlay/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'OBS Overlay Signal Verified',
        detail: `${settings?.botName || 'Bruiser'} avatar, subtitles, and interaction alerts are live.`,
        kind: 'event',
        expression: 'hyped',
      }),
    });
  };

  const handleImportBundle = async (bundle: unknown) => {
    const res = await fetch('/api/import/bundle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bundle),
    });
    const data = (await res.json()) as {
      settings?: BruiserSettings;
      commands?: CustomCommand[];
      rewards?: ViewerReward[];
      timers?: ScheduledTimer[];
      commandsImported?: number;
      rewardsImported?: number;
      timersImported?: number;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to import config bundle.');
    }
    if (data.settings) setSettings(data.settings);
    if (data.commands) setCommands(data.commands);
    if (data.rewards) setRewards(data.rewards);
    if (data.timers) setTimers(data.timers);
    return {
      commandsImported: data.commandsImported ?? 0,
      rewardsImported: data.rewardsImported ?? 0,
      timersImported: data.timersImported ?? 0,
    };
  };

  // --- New Handlers: Layouts, OBS Bridge, Vision, Polls, Games, Mod Queue, SFX, Rewards ---

  const handleSaveLayout = async (layout: OverlayLayout) => {
    setErrorBanner(null);
    const res = await fetch(`/api/layouts/${encodeURIComponent(layout.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(layout),
    });
    const data = (await res.json()) as {
      activeLayout?: OverlayLayout;
      layouts?: OverlayLayout[];
      error?: string;
    };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to save overlay layout.');
      return;
    }
    if (data.activeLayout) setActiveLayout(data.activeLayout);
    if (data.layouts) setLayouts(data.layouts);
  };

  const handleCreateLayout = async (layout: Omit<OverlayLayout, 'id' | 'updatedAt'>) => {
    setErrorBanner(null);
    const res = await fetch('/api/layouts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(layout),
    });
    const data = (await res.json()) as {
      activeLayout?: OverlayLayout;
      layouts?: OverlayLayout[];
      error?: string;
    };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to create layout.');
      return;
    }
    if (data.activeLayout) setActiveLayout(data.activeLayout);
    if (data.layouts) setLayouts(data.layouts);
  };

  const handleActivateLayout = async (id: string) => {
    setErrorBanner(null);
    const res = await fetch(`/api/layouts/${encodeURIComponent(id)}/activate`, {
      method: 'POST',
    });
    const data = (await res.json()) as {
      activeLayout?: OverlayLayout;
      layouts?: OverlayLayout[];
      error?: string;
    };
    if (res.ok) {
      if (data.activeLayout) setActiveLayout(data.activeLayout);
      if (data.layouts) setLayouts(data.layouts);
    }
  };

  const handleDeleteLayout = async (id: string) => {
    setErrorBanner(null);
    const res = await fetch(`/api/layouts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = (await res.json()) as {
      activeLayout?: OverlayLayout;
      layouts?: OverlayLayout[];
      error?: string;
    };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to delete layout.');
      return;
    }
    if (data.activeLayout) setActiveLayout(data.activeLayout);
    if (data.layouts) setLayouts(data.layouts);
  };

  const handleConnectObs = async (params: {
    type: ObsBridgeType;
    host: string;
    port: number;
    password?: string;
    autoConnect: boolean;
  }) => {
    setErrorBanner(null);
    const res = await fetch('/api/obs/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as { status?: ObsBridgeStatus; error?: string };
    if (data.status) setObsStatus(data.status);
    if (!res.ok) {
      setErrorBanner(data.error || 'Unable to connect to OBS / Streamlabs.');
    }
  };

  const handleDisconnectObs = async () => {
    const res = await fetch('/api/obs/disconnect', { method: 'POST' });
    const data = (await res.json()) as { status?: ObsBridgeStatus };
    if (data.status) setObsStatus(data.status);
  };

  const handleSwitchObsScene = async (sceneName: string) => {
    setErrorBanner(null);
    const res = await fetch('/api/obs/scene', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sceneName }),
    });
    const data = (await res.json()) as { status?: ObsBridgeStatus; error?: string };
    if (!res.ok) setErrorBanner(data.error || 'Failed to switch OBS scene.');
    if (data.status) setObsStatus(data.status);
  };

  const handleToggleObsRecord = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/obs/record-toggle', { method: 'POST' });
    const data = (await res.json()) as { status?: ObsBridgeStatus; error?: string };
    if (!res.ok) setErrorBanner(data.error || 'Failed to toggle recording.');
    if (data.status) setObsStatus(data.status);
  };

  const handleSaveObsReplay = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/obs/replay-buffer', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to save OBS Replay Buffer.');
    }
  };

  const handleSaveObsRule = async (rule: Omit<ObsSceneRule, 'id'> & { id?: number }) => {
    setErrorBanner(null);
    const res = await fetch('/api/obs/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rule),
    });
    const data = (await res.json()) as { rules?: ObsSceneRule[]; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to save OBS scene rule.');
      return;
    }
    if (data.rules) setObsRules(data.rules);
  };

  const handleDeleteObsRule = async (id: number) => {
    const res = await fetch(`/api/obs/rules/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { rules?: ObsSceneRule[] };
    if (data.rules) setObsRules(data.rules);
  };

  const handleRotateWebhookToken = async () => {
    const res = await fetch('/api/hotkey/rotate', { method: 'POST' });
    const data = (await res.json()) as { token?: string };
    if (data.token) setWebhookToken(data.token);
  };

  const handleAnalyzeScreen = async (payload: {
    imageBase64?: string;
    mimeType?: string;
    prompt?: string;
    useObs?: boolean;
  }) => {
    setErrorBanner(null);
    const res = await fetch('/api/vision/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Screen reaction failed.');
    }
  };

  const handleStartPoll = async (question: string, options: string[]) => {
    setErrorBanner(null);
    const res = await fetch('/api/polls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, options }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to start poll.');
    }
  };

  const handleEndPoll = async () => {
    setErrorBanner(null);
    await fetch('/api/polls/end', { method: 'POST' });
  };

  const handleStartScramble = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/scramble', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to start Word Scramble.');
    }
  };

  const handleEndScramble = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/scramble/end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reveal: true }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to end Word Scramble.');
    }
  };

  const handleStartBoss = async (bossName?: string, maxHp?: number) => {
    setErrorBanner(null);
    const res = await fetch('/api/games/boss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bossName, maxHp }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to start Boss Raid.');
    }
  };

  const handleEndBoss = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/boss/end', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to end Boss Raid.');
    }
  };

  const handleCancelHeist = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/heist/end', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to cancel Heist.');
    }
  };

  const handleCompleteChallenge = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/challenge/complete', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to complete challenge.');
    }
  };

  const handleCancelChallenge = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/games/challenge/cancel', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to cancel/refund challenge.');
    }
  };

  const handleApproveModReply = async (id: string, editedText?: string) => {
    setErrorBanner(null);
    const res = await fetch(`/api/modqueue/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: editedText }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to approve queued reply.');
    }
  };

  const handleDiscardModReply = async (id: string) => {
    await fetch(`/api/modqueue/${encodeURIComponent(id)}/discard`, { method: 'POST' });
  };

  const handlePlaySfx = async (sfxId: string) => {
    await fetch('/api/sfx/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sfxId }),
    });
  };

  const handleUploadSfx = async (name: string, dataUrl: string) => {
    setErrorBanner(null);
    const res = await fetch('/api/sfx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, dataUrl }),
    });
    const data = (await res.json()) as { list?: CustomSoundEffect[]; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to upload sound effect.');
      return;
    }
    if (data.list) setCustomSfx(data.list);
  };

  const handleDeleteSfx = async (id: string) => {
    const res = await fetch(`/api/sfx/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = (await res.json()) as { list?: CustomSoundEffect[] };
    if (data.list) setCustomSfx(data.list);
  };

  const handleSaveRewardMapping = async (
    mapping: Omit<TwitchRewardMapping, 'id'> & { id?: number },
  ) => {
    setErrorBanner(null);
    const res = await fetch('/api/twitch/reward-mappings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mapping),
    });
    const data = (await res.json()) as { mappings?: TwitchRewardMapping[]; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to save reward mapping.');
      return;
    }
    if (data.mappings) setRewardMappings(data.mappings);
  };

  const handleDeleteRewardMapping = async (id: number) => {
    const res = await fetch(`/api/twitch/reward-mappings/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { mappings?: TwitchRewardMapping[] };
    if (data.mappings) setRewardMappings(data.mappings);
  };

  // --- v0.6.0 Handlers: Predictions, Giveaways, Quotes, Counters, Songs, Goals, Automations, Shield, Shoutout, Discord, Twitch Info ---

  const handleStartPrediction = async (question: string, option1: string, option2: string) => {
    setErrorBanner(null);
    const res = await fetch('/api/predictions/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, option1, option2 }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to start prediction.');
    }
  };

  const handleLockPrediction = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/predictions/lock', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to lock prediction.');
    }
  };

  const handleResolvePrediction = async (winner: 1 | 2) => {
    setErrorBanner(null);
    const res = await fetch('/api/predictions/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ winnerOptionId: winner }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to resolve prediction.');
    }
  };

  const handleCancelPrediction = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/predictions/cancel', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to cancel prediction.');
    }
  };

  const handleStartGiveaway = async (title: string, keyword: string, subLuck: number) => {
    setErrorBanner(null);
    const res = await fetch('/api/giveaways/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, keyword, subLuckMultiplier: subLuck }),
    });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to open giveaway.');
    }
  };

  const handleDrawGiveaway = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/giveaways/draw', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to draw giveaway winner.');
    }
  };

  const handleEndGiveaway = async () => {
    setErrorBanner(null);
    const res = await fetch('/api/giveaways/end', { method: 'POST' });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setErrorBanner(data.error || 'Failed to end giveaway.');
    }
  };

  const handleAddQuote = async (text: string, game?: string) => {
    setErrorBanner(null);
    const res = await fetch('/api/quotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, game }),
    });
    const data = (await res.json()) as { quotes?: StreamQuote[]; error?: string };
    if (res.ok && data.quotes) setQuotes(data.quotes);
    else if (!res.ok) setErrorBanner(data.error || 'Failed to save quote.');
  };

  const handleDeleteQuote = async (id: number) => {
    const res = await fetch(`/api/quotes/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { quotes?: StreamQuote[] };
    if (res.ok && data.quotes) setQuotes(data.quotes);
  };

  const handleAdjustCounter = async (name: string, delta?: number, value?: number) => {
    const res = await fetch('/api/counters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, delta, value }),
    });
    const data = (await res.json()) as { counters?: StreamCounter[] };
    if (res.ok && data.counters) setCounters(data.counters);
  };

  const handleDeleteCounter = async (name: string) => {
    const res = await fetch(`/api/counters/${encodeURIComponent(name)}`, { method: 'DELETE' });
    const data = (await res.json()) as { counters?: StreamCounter[] };
    if (res.ok && data.counters) setCounters(data.counters);
  };

  const handleAddSong = async (title: string) => {
    const res = await fetch('/api/songs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    const data = (await res.json()) as { songs?: SongRequestItem[] };
    if (res.ok && data.songs) setSongs(data.songs);
  };

  const handleSkipSong = async () => {
    const res = await fetch('/api/songs/skip', { method: 'POST' });
    const data = (await res.json()) as { songs?: SongRequestItem[] };
    if (res.ok && data.songs) setSongs(data.songs);
  };

  const handleClearSongs = async () => {
    const res = await fetch('/api/songs/clear', { method: 'POST' });
    const data = (await res.json()) as { songs?: SongRequestItem[] };
    if (res.ok && data.songs) setSongs(data.songs);
  };

  const handleSaveGoal = async (goal: {
    id?: number;
    title: string;
    goalType: StreamGoalType;
    currentValue: number;
    targetValue: number;
    enabled?: boolean;
  }) => {
    const res = await fetch('/api/goals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(goal),
    });
    const data = (await res.json()) as { goals?: StreamGoal[] };
    if (res.ok && data.goals) setGoals(data.goals);
  };

  const handleDeleteGoal = async (id: number) => {
    const res = await fetch(`/api/goals/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { goals?: StreamGoal[] };
    if (res.ok && data.goals) setGoals(data.goals);
  };

  const handleSaveAutomation = async (
    rule: Omit<AutomationRule, 'id' | 'lastFiredAt'> & { id?: number },
  ) => {
    const res = await fetch('/api/automations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rule),
    });
    const data = (await res.json()) as { automations?: AutomationRule[] };
    if (res.ok && data.automations) setAutomations(data.automations);
  };

  const handleDeleteAutomation = async (id: number) => {
    const res = await fetch(`/api/automations/${id}`, { method: 'DELETE' });
    const data = (await res.json()) as { automations?: AutomationRule[] };
    if (res.ok && data.automations) setAutomations(data.automations);
  };

  const handleTestAutomation = async (id: number) => {
    await fetch(`/api/automations/${id}/test`, { method: 'POST' });
  };

  const handleToggleShieldMode = async (enabled: boolean) => {
    setErrorBanner(null);
    const res = await fetch('/api/moderation/shield', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: enabled }),
    });
    const data = (await res.json()) as { settings?: BruiserSettings; error?: string };
    if (data.settings) setSettings(data.settings);
    if (!res.ok) setErrorBanner(data.error || 'Failed to toggle Shield Mode.');
  };

  const handleTriggerShoutout = async (targetUser: string): Promise<string | void> => {
    setErrorBanner(null);
    const res = await fetch('/api/shoutout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: targetUser }),
    });
    const data = (await res.json()) as { message?: string; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Shoutout failed.');
      return data.error;
    }
    return data.message;
  };

  const handlePushTwitchChannelInfo = async (
    title: string,
    game: string,
  ): Promise<string | void> => {
    setErrorBanner(null);
    const res = await fetch('/api/twitch/channel-info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, gameName: game }),
    });
    const data = (await res.json()) as { message?: string; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Failed to update Twitch title/game.');
      return data.error;
    }
    return data.message;
  };

  const handleSaveDiscordWebhook = async (webhookUrl: string) => {
    setErrorBanner(null);
    const res = await fetch('/api/discord/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookUrl }),
    });
    const data = (await res.json()) as { status?: DiscordWebhookStatus; error?: string };
    if (data.status) setDiscordStatus(data.status);
    if (!res.ok) setErrorBanner(data.error || 'Failed to save Discord webhook.');
  };

  const handleTestDiscordWebhook = async (): Promise<string | void> => {
    const res = await fetch('/api/discord/test', { method: 'POST' });
    const data = (await res.json()) as { message?: string; error?: string };
    if (!res.ok) {
      setErrorBanner(data.error || 'Discord test failed.');
      return data.error;
    }
    return data.message;
  };

  // Dashboard keyboard shortcuts (Alt+Shift+C Clip, Alt+Shift+M Mute, Alt+Shift+T Trivia, Alt+Shift+V OBS Vision)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || !e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'c') {
        e.preventDefault();
        void handleCreateClip('studio');
      } else if (key === 'm') {
        e.preventDefault();
        const cur = settingsRef.current;
        if (cur) {
          void handleUpdateSettings({ emergencyMuted: !cur.emergencyMuted });
        }
      } else if (key === 't') {
        e.preventDefault();
        void handleStartTrivia();
      } else if (key === 'v') {
        e.preventDefault();
        void handleAnalyzeScreen({ useObs: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
                  onClick={() => {
                    setActiveTab(tab.id);
                    window.scrollTo({ top: 0, behavior: 'instant' });
                  }}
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
              onClick={() => {
                setActiveTab(tab.id);
                window.scrollTo({ top: 0, behavior: 'instant' });
              }}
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
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-5">
        {streamStatus?.justEnded && (
          <div
            role="status"
            className="mb-4 px-4 py-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-100 text-xs flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <Radio className="w-4 h-4 text-amber-300 shrink-0" />
              <span>
                Your connected stream has ended, and Bruiser AI is still running in the background.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowRecap(true)}
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold"
              >
                View Recap
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleUpdateSettings({ aiEnabled: false });
                  void handleDismissStreamEnded();
                }}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium"
              >
                Pause AI
              </button>
              <button
                type="button"
                onClick={() => void handleStopServer()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              >
                Stop Server
              </button>
              <button
                type="button"
                onClick={() => void handleDismissStreamEnded()}
                className="px-2 py-1.5 text-amber-200 hover:text-white font-medium"
              >
                Keep Running
              </button>
            </div>
          </div>
        )}

        {errorBanner && (
          <div
            role="alert"
            className="mb-5 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center justify-between gap-4"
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Studio Rail */}
          <aside className="lg:col-span-3 space-y-4 lg:sticky lg:top-20 lg:self-start">
            <div className="bg-[#11121A] border border-white/8 rounded-2xl p-5 space-y-4">
              <AvatarStage
                avatarId={settings.avatarId}
                expression={avatarExpression}
                botName={settings.botName}
                size="lg"
                isSpeakingAudio={isSpeakingAudio}
                audioLevel={audioLevel}
                customIdleUrl={settings.customAvatarIdleUrl}
                customTalkingUrl={settings.customAvatarTalkingUrl}
                customHypedUrl={settings.customAvatarHypedUrl}
                customSarcasticUrl={settings.customAvatarSarcasticUrl}
                customAlertUrl={settings.customAvatarAlertUrl}
              />

              {latestSubtitle && (
                <p className="text-xs text-slate-300 text-center leading-relaxed border-t border-white/8 pt-3 line-clamp-2">
                  “{latestSubtitle}”
                </p>
              )}

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/8 text-xs">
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

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/8">
                <button
                  type="button"
                  onClick={() => setShowOnboarding(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-300 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3 h-3 text-violet-400" />
                  <span>Setup Guide</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRecap(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-300 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Award className="w-3 h-3 text-blue-400" />
                  <span>Stream Recap</span>
                </button>
              </div>
            </div>

            <div className="bg-[#11121A] border border-white/8 rounded-2xl p-5">
              <PlatformAccountsPanel
                accounts={accounts}
                settings={settings}
                streamStatus={streamStatus}
                onAccountsChange={setAccounts}
              />
            </div>

            <AppUpdateCard />
          </aside>

          {/* Main Workspace Area */}
          <div className="lg:col-span-9 min-w-0">
            {activeTab === 'studio' && (
              <LiveStudioTab
                settings={settings}
                accounts={accounts}
                obsStatus={obsStatus}
                streamStatus={streamStatus}
                clips={clips}
                chatLogs={chatLogs}
                activeTrivia={activeTrivia}
                activePoll={activePoll}
                activeScramble={activeScramble}
                activeBoss={activeBoss}
                activePrediction={activePrediction}
                activeGiveaway={activeGiveaway}
                activeHeist={activeHeist}
                activeChallenge={activeChallenge}
                pendingModReplies={pendingModReplies}
                customSfx={customSfx}
                audioEnabled={audioEnabled}
                onToggleAudio={() => setAudioEnabled((prev) => !prev)}
                onUpdateSettings={handleUpdateSettings}
                onSyncTwitchChannel={handleSyncTwitchChannel}
                onPushTwitchChannelInfo={handlePushTwitchChannelInfo}
                onToggleShieldMode={handleToggleShieldMode}
                onAdjustCounter={(name, delta) => handleAdjustCounter(name, delta)}
                onCreateClip={handleCreateClip}
                onAnalyzeScreen={handleAnalyzeScreen}
                onClearChat={handleClearChat}
                onStartTrivia={handleStartTrivia}
                onSendTriviaHint={handleSendTriviaHint}
                onEndTrivia={handleEndTrivia}
                onEndPoll={handleEndPoll}
                onEndScramble={handleEndScramble}
                onEndBoss={handleEndBoss}
                onCompleteChallenge={handleCompleteChallenge}
                onCancelChallenge={handleCancelChallenge}
                onTriggerEvent={handleTriggerEvent}
                onSendMessage={handleSendMessage}
                onSayAsBruiser={handleSayAsBruiser}
                onApproveModReply={handleApproveModReply}
                onDiscardModReply={handleDiscardModReply}
                onPlaySfx={handlePlaySfx}
              />
            )}

            {activeTab === 'personality' && (
              <PersonalityVoiceTab
                settings={settings}
                currentExpression={avatarExpression}
                layouts={layouts}
                obsScenes={obsStatus.scenes}
                customSfx={customSfx}
                rewardMappings={rewardMappings}
                twitchConnected={accounts.twitch.connected}
                onUpdateSettings={handleUpdateSettings}
                onTestVoice={handleTestVoice}
                onPreviewExpression={handlePreviewExpression}
                onSaveRewardMapping={handleSaveRewardMapping}
                onDeleteRewardMapping={handleDeleteRewardMapping}
              />
            )}

            {activeTab === 'viewers' && (
              <ViewersGamesTab
                settings={settings}
                viewers={viewers}
                rewards={rewards}
                clips={clips}
                quotes={quotes}
                counters={counters}
                songs={songs}
                activeTrivia={activeTrivia}
                activePoll={activePoll}
                activeScramble={activeScramble}
                activeBoss={activeBoss}
                activePrediction={activePrediction}
                activeGiveaway={activeGiveaway}
                activeHeist={activeHeist}
                activeChallenge={activeChallenge}
                onUpdateSettings={handleUpdateSettings}
                onUpdateViewer={handleUpdateViewer}
                onCreateReward={handleCreateReward}
                onUpdateReward={handleUpdateReward}
                onDeleteReward={handleDeleteReward}
                onStartTrivia={handleStartTrivia}
                onSendTriviaHint={handleSendTriviaHint}
                onEndTrivia={handleEndTrivia}
                onStartPoll={handleStartPoll}
                onEndPoll={handleEndPoll}
                onStartScramble={handleStartScramble}
                onEndScramble={handleEndScramble}
                onStartBoss={handleStartBoss}
                onEndBoss={handleEndBoss}
                onCancelHeist={handleCancelHeist}
                onCompleteChallenge={handleCompleteChallenge}
                onCancelChallenge={handleCancelChallenge}
                onTriggerEvent={handleTriggerEvent}
                onStartPrediction={handleStartPrediction}
                onLockPrediction={handleLockPrediction}
                onResolvePrediction={handleResolvePrediction}
                onCancelPrediction={handleCancelPrediction}
                onStartGiveaway={handleStartGiveaway}
                onDrawGiveaway={handleDrawGiveaway}
                onEndGiveaway={handleEndGiveaway}
                onAddQuote={handleAddQuote}
                onDeleteQuote={handleDeleteQuote}
                onAdjustCounter={handleAdjustCounter}
                onDeleteCounter={handleDeleteCounter}
                onAddSong={handleAddSong}
                onSkipSong={handleSkipSong}
                onClearSongs={handleClearSongs}
                onRepostClip={async (clip) => {
                  await handleSayAsBruiser({
                    text: `Check out this clip: ${clip.url}`,
                    expression: 'hyped',
                    broadcastToChat: true,
                  });
                }}
              />
            )}

            {activeTab === 'moderation' && (
              <ModerationCommandsTab
                settings={settings}
                pacing={pacing}
                commands={commands}
                timers={timers}
                customSfx={customSfx}
                usage={usage}
                usageLogs={usageLogs}
                discordStatus={discordStatus}
                onUpdateSettings={handleUpdateSettings}
                onToggleShieldMode={handleToggleShieldMode}
                onTriggerShoutout={handleTriggerShoutout}
                onSaveDiscordWebhook={handleSaveDiscordWebhook}
                onTestDiscordWebhook={handleTestDiscordWebhook}
                onSaveCommand={handleSaveCommand}
                onDeleteCommand={handleDeleteCommand}
                onCreateTimer={handleCreateTimer}
                onUpdateTimer={handleUpdateTimer}
                onDeleteTimer={handleDeleteTimer}
                onPlaySfx={handlePlaySfx}
                onUploadSfx={handleUploadSfx}
                onDeleteSfx={handleDeleteSfx}
              />
            )}

            {activeTab === 'overlays' && (
              <ObsOverlaysTab
                settings={settings}
                expression={avatarExpression}
                layouts={layouts}
                activeLayout={activeLayout}
                obsStatus={obsStatus}
                obsRules={obsRules}
                goals={goals}
                automations={automations}
                customSfx={customSfx}
                webhookToken={webhookToken}
                onUpdateSettings={handleUpdateSettings}
                onSaveLayout={handleSaveLayout}
                onCreateLayout={handleCreateLayout}
                onActivateLayout={handleActivateLayout}
                onDeleteLayout={handleDeleteLayout}
                onConnectObs={handleConnectObs}
                onDisconnectObs={handleDisconnectObs}
                onSwitchObsScene={handleSwitchObsScene}
                onToggleObsRecord={handleToggleObsRecord}
                onSaveObsReplay={handleSaveObsReplay}
                onSaveObsRule={handleSaveObsRule}
                onDeleteObsRule={handleDeleteObsRule}
                onSaveGoal={handleSaveGoal}
                onDeleteGoal={handleDeleteGoal}
                onSaveAutomation={handleSaveAutomation}
                onDeleteAutomation={handleDeleteAutomation}
                onTestAutomation={handleTestAutomation}
                onRotateWebhookToken={handleRotateWebhookToken}
                onTestOverlay={handleTestOverlay}
                onImportBundle={handleImportBundle}
              />
            )}
          </div>
        </div>
      </main>

      {showOnboarding && (
        <OnboardingWizardModal
          settings={settings}
          accounts={accounts}
          obsStatus={obsStatus}
          onUpdateSettings={handleUpdateSettings}
          onComplete={async () => {
            await handleUpdateSettings({ onboardingCompleted: true });
            setShowOnboarding(false);
          }}
          onClose={() => {
            void handleUpdateSettings({ onboardingCompleted: true });
            setShowOnboarding(false);
          }}
          onOpenOverlaysTab={() => {
            void handleUpdateSettings({ onboardingCompleted: true });
            setShowOnboarding(false);
            setActiveTab('overlays');
          }}
        />
      )}

      {showRecap && <StreamRecapModal onClose={() => setShowRecap(false)} />}
    </div>
  );
}
