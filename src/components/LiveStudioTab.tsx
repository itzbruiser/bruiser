import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  Check,
  Dices,
  ExternalLink,
  Headphones,
  HelpCircle,
  Lightbulb,
  Megaphone,
  Mic,
  MicOff,
  Music2,
  Radio,
  RefreshCw,
  Scissors,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Swords,
  Trash2,
  Trophy,
  UploadCloud,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_TTS_READ_CATEGORIES,
  detectVoiceIntent,
  getActiveModelLabel,
  sanitizeCommandPrefix,
} from '../../server/utils/logic.ts';
import { TtsFilterPanel } from './TtsFilterPanel.tsx';
import { BUILT_IN_SFX } from '../utils/sfx.ts';
import type {
  ActiveBossRaid,
  ActiveChallenge,
  ActiveGiveaway,
  ActiveHeist,
  ActivePoll,
  ActivePrediction,
  ActiveScramble,
  ActiveTrivia,
  AvatarExpression,
  BruiserSettings,
  ChatLogEntry,
  CreatedClip,
  CustomSoundEffect,
  ObsBridgeStatus,
  PendingModReply,
  PlatformAccountsStatus,
  PlatformId,
  StreamLiveStatus,
  ViewerProfile,
} from '../types/bruiser.ts';

interface LiveStudioTabProps {
  settings: BruiserSettings;
  accounts: PlatformAccountsStatus;
  obsStatus: ObsBridgeStatus;
  streamStatus: StreamLiveStatus | null;
  clips: CreatedClip[];
  chatLogs: ChatLogEntry[];
  activeTrivia: ActiveTrivia | null;
  activePoll: ActivePoll | null;
  activeScramble: ActiveScramble | null;
  activeBoss: ActiveBossRaid | null;
  activePrediction: ActivePrediction | null;
  activeGiveaway: ActiveGiveaway | null;
  activeHeist: ActiveHeist | null;
  activeChallenge: ActiveChallenge | null;
  pendingModReplies: PendingModReply[];
  customSfx: CustomSoundEffect[];
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onSyncTwitchChannel: () => Promise<void>;
  onPushTwitchChannelInfo: (title: string, game: string) => Promise<string | void>;
  onToggleShieldMode: (enabled: boolean) => Promise<void>;
  onAdjustCounter: (name: string, delta: number) => Promise<void>;
  onCreateClip: (source?: 'studio' | 'voice') => Promise<CreatedClip | null>;
  onAnalyzeScreen: (payload: {
    imageBase64?: string;
    mimeType?: string;
    prompt?: string;
    useObs?: boolean;
  }) => Promise<void>;
  onClearChat: () => Promise<void>;
  onStartTrivia: () => Promise<void>;
  onSendTriviaHint: () => Promise<void>;
  onEndTrivia: () => Promise<void>;
  onEndPoll: () => Promise<void>;
  onEndScramble: () => Promise<void>;
  onEndBoss: () => Promise<void>;
  onCompleteChallenge: () => Promise<void>;
  onCancelChallenge: () => Promise<void>;
  onTriggerEvent: () => Promise<void>;
  onSendMessage: (payload: {
    author: string;
    role: ViewerProfile['role'];
    text: string;
    platform?: PlatformId;
  }) => Promise<void>;
  onSayAsBruiser: (payload: {
    text: string;
    expression: AvatarExpression;
    broadcastToChat: boolean;
  }) => Promise<void>;
  onApproveModReply: (id: string, editedText?: string) => Promise<void>;
  onDiscardModReply: (id: string) => Promise<void>;
  onPlaySfx: (sfxId: string) => Promise<void>;
}

type SpeechRecognitionResultLike = ArrayLike<{ transcript: string }> & {
  isFinal?: boolean;
};

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((event: { resultIndex?: number; results: ArrayLike<SpeechRecognitionResultLike> }) => void)
    | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function formatSpeechError(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Allow mic access in your browser bar to use voice input.';
    case 'no-speech':
      return 'No speech detected — try speaking a bit closer to your mic.';
    case 'audio-capture':
      return 'No working microphone detected by the browser.';
    case 'network':
      return 'Browser speech service could not be reached. Check internet connection.';
    case 'aborted':
      return '';
    default:
      return code ? `Voice input stopped (${code}).` : 'Voice input stopped.';
  }
}

export function LiveStudioTab({
  settings,
  accounts,
  obsStatus,
  streamStatus,
  clips,
  chatLogs,
  activeTrivia,
  activePoll,
  activeScramble,
  activeBoss,
  activePrediction,
  activeGiveaway,
  activeHeist,
  activeChallenge,
  pendingModReplies,
  customSfx,
  audioEnabled,
  onToggleAudio,
  onUpdateSettings,
  onSyncTwitchChannel,
  onPushTwitchChannelInfo,
  onToggleShieldMode,
  onAdjustCounter,
  onCreateClip,
  onAnalyzeScreen,
  onClearChat,
  onStartTrivia,
  onSendTriviaHint,
  onEndTrivia,
  onEndPoll,
  onEndScramble,
  onEndBoss,
  onCompleteChallenge,
  onCancelChallenge,
  onTriggerEvent,
  onSendMessage,
  onSayAsBruiser,
  onApproveModReply,
  onDiscardModReply,
  onPlaySfx,
}: LiveStudioTabProps) {
  const [composerMode, setComposerMode] = useState<'viewer' | 'bruiser'>('viewer');
  const [platformFilter, setPlatformFilter] = useState<'all' | PlatformId>('all');
  const [author, setAuthor] = useState('KairoGG');
  const [role, setRole] = useState<ViewerProfile['role']>('viewer');
  const [sayExpression, setSayExpression] = useState<AvatarExpression>('speaking');
  const [broadcastToChat, setBroadcastToChat] = useState(true);
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [listeningMic, setListeningMic] = useState(false);
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [recentClip, setRecentClip] = useState<CreatedClip | null>(null);
  const [showSfxStrip, setShowSfxStrip] = useState(false);
  const [showTtsFilter, setShowTtsFilter] = useState(false);
  const [modDrafts, setModDrafts] = useState<Record<string, string>>({});
  const ttsPopoverRef = useRef<HTMLDivElement | null>(null);

  const [gameDraft, setGameDraft] = useState(settings.streamGame || '');
  const [topicDraft, setTopicDraft] = useState(settings.streamTopic || '');
  const contextDebounceRef = useRef<number | null>(null);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const prevLogCountRef = useRef<number>(chatLogs.length);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const handsFreeRef = useRef(false);
  handsFreeRef.current = handsFreeActive;
  const botNameRef = useRef(settings.botName);
  botNameRef.current = settings.botName;
  const wakeWordRef = useRef(settings.voiceWakeWord || '');
  wakeWordRef.current = settings.voiceWakeWord || '';
  const voiceCooldownMsRef = useRef((settings.voiceCmdCooldownSec ?? 5) * 1000);
  voiceCooldownMsRef.current = (settings.voiceCmdCooldownSec ?? 5) * 1000;
  const lastVoiceTriggerRef = useRef<number>(0);

  const prefix = sanitizeCommandPrefix(settings.commandPrefix);
  useEffect(() => {
    if (!showTtsFilter) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ttsPopoverRef.current && !ttsPopoverRef.current.contains(e.target as Node)) {
        setShowTtsFilter(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowTtsFilter(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showTtsFilter]);

  const activeModelLabel = getActiveModelLabel(settings);
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  useEffect(() => {
    setGameDraft(settings.streamGame || '');
  }, [settings.streamGame]);

  useEffect(() => {
    setTopicDraft(settings.streamTopic || '');
  }, [settings.streamTopic]);

  useEffect(() => {
    if (clips.length > 0 && (!recentClip || clips[0].id !== recentClip.id)) {
      setRecentClip(clips[0]);
    }
  }, [clips, recentClip]);

  // Scroll ONLY the inner chat container when new messages arrive (never scroll the window!)
  useEffect(() => {
    const container = feedContainerRef.current;
    const grew = chatLogs.length > prevLogCountRef.current;
    prevLogCountRef.current = chatLogs.length;

    if (!container || !grew) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom < 180) {
      container.scrollTop = container.scrollHeight;
    }
  }, [chatLogs.length]);

  useEffect(() => {
    return () => {
      handsFreeRef.current = false;
      if (contextDebounceRef.current !== null) {
        window.clearTimeout(contextDebounceRef.current);
      }
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const scheduleContextSave = (nextGame: string, nextTopic: string) => {
    if (contextDebounceRef.current !== null) {
      window.clearTimeout(contextDebounceRef.current);
    }
    contextDebounceRef.current = window.setTimeout(() => {
      contextDebounceRef.current = null;
      void onUpdateSettings({ streamGame: nextGame, streamTopic: nextTopic });
    }, 450);
  };

  const stopAnyRecognition = () => {
    handsFreeRef.current = false;
    setHandsFreeActive(false);
    setListeningMic(false);
    setInterimTranscript('');
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
  };

  const captureBrowserFrameAndAnalyze = async (prompt?: string) => {
    if (obsStatus.connected && obsStatus.type === 'obs') {
      await onAnalyzeScreen({ useObs: true, prompt });
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setVoiceFeedback('Connect OBS WebSocket in OBS Overlays or use Chrome/Edge to share a screen frame.');
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => window.setTimeout(r, 150));
      const canvas = document.createElement('canvas');
      const targetW = Math.min(960, video.videoWidth || 960);
      const scale = targetW / Math.max(1, video.videoWidth || 960);
      canvas.width = targetW;
      canvas.height = Math.round((video.videoHeight || 540) * scale);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        const base64 = dataUrl.split(',')[1] || '';
        if (base64) {
          await onAnalyzeScreen({ imageBase64: base64, mimeType: 'image/jpeg', prompt });
        }
      }
    } catch {
      setVoiceFeedback('Screen capture cancelled.');
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
    }
  };

  const handleVoiceCommandPhrase = async (transcript: string, isHandsFree: boolean) => {
    const intent = detectVoiceIntent(transcript, botNameRef.current, wakeWordRef.current);
    const now = Date.now();
    if (isHandsFree && intent.kind !== 'dictate') {
      if (now - lastVoiceTriggerRef.current < voiceCooldownMsRef.current) {
        return true;
      }
      lastVoiceTriggerRef.current = now;
    }
    if (intent.kind === 'clip') {
      setVoiceFeedback(`Heard "${transcript}" — creating Twitch clip...`);
      const created = await onCreateClip('voice');
      if (created) {
        setRecentClip(created);
        setVoiceFeedback(`Clip saved: ${created.url}`);
      } else {
        setVoiceFeedback(null);
      }
      return true;
    }
    if (intent.kind === 'vision') {
      setVoiceFeedback(`Heard "${transcript}" — checking your screen...`);
      await captureBrowserFrameAndAnalyze(intent.prompt);
      return true;
    }
    if (intent.kind === 'counter' && intent.counterName && intent.delta) {
      setVoiceFeedback(`Heard "${transcript}" — updating ${intent.counterName} counter...`);
      await onAdjustCounter(intent.counterName, intent.delta);
      return true;
    }
    if (isHandsFree && intent.kind === 'ask' && intent.prompt) {
      setVoiceFeedback(`Heard "${transcript}" — sending to ${botNameRef.current}...`);
      await onSendMessage({
        author: 'Streamer',
        role: 'broadcaster',
        text: `@${botNameRef.current} ${intent.prompt}`,
        platform: 'twitch',
      });
      return true;
    }
    return false;
  };

  const toggleVoiceMic = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceFeedback('Voice-to-text requires Chrome, Edge, or Brave (Web Speech API).');
      return;
    }

    if (listeningMic) {
      stopAnyRecognition();
      setVoiceFeedback(null);
      return;
    }

    stopAnyRecognition();
    setVoiceFeedback('Listening... speak your message or say "clip that".');

    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      const startIdx = event.resultIndex ?? 0;
      for (let i = startIdx; i < event.results.length; i += 1) {
        const res = event.results[i];
        const phrase = res?.[0]?.transcript?.trim() || '';
        if (!phrase) continue;
        if (res.isFinal) {
          finalChunk += (finalChunk ? ' ' : '') + phrase;
        } else {
          interim += (interim ? ' ' : '') + phrase;
        }
      }
      setInterimTranscript(interim);
      if (finalChunk) {
        void handleVoiceCommandPhrase(finalChunk, false).then((handledAsCmd) => {
          if (!handledAsCmd) {
            setMessageText((prev) => (prev ? `${prev} ${finalChunk}` : finalChunk));
            setVoiceFeedback(`Transcribed: "${finalChunk}"`);
          }
        });
      }
    };
    rec.onerror = (evt) => {
      const msg = formatSpeechError(evt?.error);
      if (msg) setVoiceFeedback(msg);
      setListeningMic(false);
      setInterimTranscript('');
    };
    rec.onend = () => {
      setListeningMic(false);
      setInterimTranscript('');
    };
    recognitionRef.current = rec;
    setListeningMic(true);
    try {
      rec.start();
    } catch {
      setListeningMic(false);
      setVoiceFeedback('Could not start microphone capture.');
    }
  };

  const toggleHandsFreeVoice = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceFeedback('Hands-free voice commands require Chrome, Edge, or Brave.');
      return;
    }

    if (handsFreeActive) {
      stopAnyRecognition();
      setVoiceFeedback('Hands-free voice listener stopped.');
      return;
    }

    stopAnyRecognition();
    handsFreeRef.current = true;
    setHandsFreeActive(true);
    setVoiceFeedback(
      `Hands-free active — say "clip that" or "Hey ${settings.botName} ..." anytime.`,
    );

    const startLoop = () => {
      if (!handsFreeRef.current) return;
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.continuous = true;
      rec.onresult = (event) => {
        let interim = '';
        const startIdx = event.resultIndex ?? 0;
        for (let i = startIdx; i < event.results.length; i += 1) {
          const res = event.results[i];
          const phrase = res?.[0]?.transcript?.trim() || '';
          if (!phrase) continue;
          if (res.isFinal) {
            void handleVoiceCommandPhrase(phrase, true);
          } else {
            interim += (interim ? ' ' : '') + phrase;
          }
        }
        setInterimTranscript(interim);
      };
      rec.onerror = (evt) => {
        if (evt?.error === 'not-allowed' || evt?.error === 'service-not-allowed' || evt?.error === 'audio-capture') {
          handsFreeRef.current = false;
          setHandsFreeActive(false);
          setVoiceFeedback(formatSpeechError(evt.error));
        }
      };
      rec.onend = () => {
        setInterimTranscript('');
        if (handsFreeRef.current) {
          window.setTimeout(startLoop, 400);
        }
      };
      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        handsFreeRef.current = false;
        setHandsFreeActive(false);
        setVoiceFeedback('Could not start hands-free voice listener.');
      }
    };

    startLoop();
  };

  const filteredLogs = useMemo(() => {
    if (platformFilter === 'all') return chatLogs;
    return chatLogs.filter((entry) => entry.platform === platformFilter);
  }, [chatLogs, platformFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!messageText.trim() || sending) return;
    setSending(true);
    try {
      const textToSend = messageText.trim();
      setMessageText('');
      if (composerMode === 'bruiser') {
        await onSayAsBruiser({
          text: textToSend,
          expression: sayExpression,
          broadcastToChat,
        });
      } else {
        await onSendMessage({
          author,
          role,
          text: textToSend,
          platform: platformFilter === 'all' ? 'twitch' : platformFilter,
        });
      }
    } finally {
      setSending(false);
    }
  };

  const runQuickPrompt = async (text: string) => {
    if (sending) return;
    setSending(true);
    try {
      await onSendMessage({ author, role, text, platform: 'twitch' });
    } finally {
      setSending(false);
    }
  };

  const handleAction = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const livePlatforms: string[] = [];
  if (accounts.twitch.ircConnected) livePlatforms.push(`Twitch #${accounts.twitch.channel}`);
  if (accounts.youtube.chatConnected) livePlatforms.push('YouTube Live');

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] min-h-[580px] bg-[#11121A] border border-white/8 rounded-2xl overflow-hidden">
      {/* Studio Toolbar */}
      <div className="px-5 py-3.5 border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-base font-semibold text-white">Live Chat & Co-Host Feed</h1>
            {streamStatus?.isLive && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>LIVE</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5">
            <span>
              {livePlatforms.length > 0
                ? livePlatforms.join(' + ')
                : `Studio #${settings.twitchChannel || 'studio-live'}`}
            </span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{settings.personalityPreset}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-slate-300">{activeModelLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleAudio}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors ${
              audioEnabled
                ? 'bg-violet-600/15 border-violet-500/40 text-violet-200 hover:bg-violet-600/25'
                : 'bg-[#151722] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{audioEnabled ? 'Audio On' : 'Audio Muted'}</span>
          </button>

          {/* 1-Click Speech Audience & Selective Read Filter */}
          <div className="relative" ref={ttsPopoverRef}>
            {(() => {
              const mode = settings.ttsReadMode || 'selective';
              const cats = {
                ...DEFAULT_TTS_READ_CATEGORIES,
                ...(settings.ttsReadCategories || {}),
              };
              const enabledCount = Object.values(cats).filter(Boolean).length;
              const isOff = !settings.ttsEnabled;

              const label = isOff
                ? 'Read: Off'
                : mode === 'streamer_only'
                  ? 'Read: Streamer Only'
                  : mode === 'everything'
                    ? 'Read: Everyone'
                    : `Read: Selective (${enabledCount}/6)`;

              const tone = isOff
                ? 'bg-[#151722] border-white/10 text-slate-400 hover:text-white'
                : mode === 'streamer_only'
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-200 hover:bg-amber-500/25'
                  : mode === 'everything'
                    ? 'bg-violet-600/15 border-violet-500/45 text-violet-200 hover:bg-violet-600/25'
                    : 'bg-blue-600/15 border-blue-500/45 text-blue-200 hover:bg-blue-600/25';

              return (
                <>
                  <button
                    type="button"
                    aria-expanded={showTtsFilter}
                    aria-haspopup="dialog"
                    onClick={() => setShowTtsFilter((prev) => !prev)}
                    title="Choose what gets read aloud and whether only you or the whole stream hears it"
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border transition-colors ${tone}`}
                  >
                    {isOff ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : mode === 'streamer_only' ? (
                      <Headphones className="w-3.5 h-3.5" />
                    ) : mode === 'everything' ? (
                      <Radio className="w-3.5 h-3.5" />
                    ) : (
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                    )}
                    <span>{label}</span>
                  </button>

                  {showTtsFilter && (
                    <div
                      role="dialog"
                      aria-label="Voice read filter settings"
                      className="absolute right-0 sm:left-0 top-full mt-2 z-40 w-[min(94vw,600px)] rounded-2xl bg-[#11121A] border border-white/15 shadow-2xl p-3.5"
                    >
                      <TtsFilterPanel
                        settings={settings}
                        onUpdateSettings={onUpdateSettings}
                        compact
                        showMasterToggle
                      />
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          <button
            type="button"
            onClick={() => void handleAction('vision', () => captureBrowserFrameAndAnalyze())}
            disabled={busyAction !== null}
            title={
              obsStatus.connected && obsStatus.type === 'obs'
                ? 'Capture active OBS scene and let Bruiser react using free-tier Gemini Vision (Alt+Shift+V)'
                : 'Share a single screen/game frame for Bruiser to react to (Alt+Shift+V)'
            }
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#151722] hover:bg-white/8 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-400" />
            <span>{busyAction === 'vision' ? 'Looking...' : 'Look at Screen'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void handleAction('clip', async () => {
                const created = await onCreateClip('studio');
                if (created) setRecentClip(created);
              })
            }
            disabled={busyAction !== null}
            title="Create a Twitch clip of the last 30 seconds (Alt+Shift+C, 'clip that', or !clip)"
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#151722] hover:bg-white/8 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Scissors className="w-3.5 h-3.5 text-emerald-400" />
            <span>{busyAction === 'clip' ? 'Clipping...' : 'Clip'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleAction('trivia', onStartTrivia)}
            disabled={busyAction !== null}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#151722] hover:bg-white/8 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
            <span>{busyAction === 'trivia' ? 'Starting...' : 'Trivia'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleAction('event', onTriggerEvent)}
            disabled={busyAction !== null}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#151722] hover:bg-white/8 border border-white/10 text-slate-200 whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <Zap className="w-3.5 h-3.5 text-violet-400" />
            <span>{busyAction === 'event' ? 'Generating...' : 'Event'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void handleAction('shield', () => onToggleShieldMode(!settings.shieldModeActive))
            }
            disabled={busyAction !== null}
            title="Toggle Anti-Raid Shield Mode (blocks links, caps & enables Twitch Shield Mode)"
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
              settings.shieldModeActive
                ? 'bg-rose-600 border-rose-500 text-white'
                : 'bg-[#151722] hover:bg-white/8 border-white/10 text-slate-300'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{settings.shieldModeActive ? 'Shield ON' : 'Shield'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSfxStrip((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
              showSfxStrip
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                : 'bg-[#151722] hover:bg-white/8 border-white/10 text-slate-300'
            }`}
            title="Toggle Quick Soundboard SFX strip"
          >
            <Music2 className="w-3.5 h-3.5 text-amber-400" />
            <span>SFX</span>
          </button>

          <button
            type="button"
            onClick={() => void handleAction('clear', onClearChat)}
            disabled={busyAction !== null}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-white/5 transition-colors"
            title="Clear Chat History"
            aria-label="Clear Chat History"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Stream Context + Platform Filter Strip */}
      <div className="px-5 py-2.5 border-b border-white/8 bg-[#0E0F17] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <input
            type="text"
            value={gameDraft}
            onChange={(e) => {
              setGameDraft(e.target.value);
              scheduleContextSave(e.target.value, topicDraft);
            }}
            aria-label="Currently playing game or category"
            placeholder="Game / Category (Valorant)"
            className="w-52 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
          />
          <input
            type="text"
            value={topicDraft}
            onChange={(e) => {
              setTopicDraft(e.target.value);
              scheduleContextSave(gameDraft, e.target.value);
            }}
            aria-label="Stream topic or vibe"
            placeholder="Stream topic / vibe (helps AI stay on-topic)"
            className="flex-1 min-w-[180px] bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
          />
          {accounts.twitch.connected && (
            <>
              <button
                type="button"
                onClick={() => void handleAction('sync-twitch', onSyncTwitchChannel)}
                disabled={busyAction !== null}
                title="Pull live game & stream title from Twitch"
                className="px-2.5 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-xs text-slate-200 whitespace-nowrap inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 text-violet-400 ${busyAction === 'sync-twitch' ? 'animate-spin' : ''}`}
                />
                <span>Pull Twitch</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleAction('push-twitch', async () => {
                    const msg = await onPushTwitchChannelInfo(topicDraft, gameDraft);
                    if (msg) setVoiceFeedback(msg);
                  })
                }
                disabled={busyAction !== null}
                title="Update your live Twitch stream title and game/category immediately"
                className="px-2.5 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/35 text-xs text-violet-200 whitespace-nowrap inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <UploadCloud className="w-3 h-3 text-violet-300" />
                <span>{busyAction === 'push-twitch' ? 'Pushing...' : 'Push to Twitch'}</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 bg-[#151722] p-0.5 rounded-lg border border-white/8 shrink-0">
          {(['all', 'twitch', 'youtube', 'tiktok'] as const).map((plat) => (
            <button
              key={plat}
              type="button"
              onClick={() => setPlatformFilter(plat)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize transition-colors ${
                platformFilter === plat
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {plat}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Soundboard SFX Strip */}
      {showSfxStrip && (
        <div className="px-5 py-2 bg-[#0D0E15] border-b border-white/8 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-amber-300 mr-1">Soundboard:</span>
          {BUILT_IN_SFX.map((sfx) => (
            <button
              key={sfx.id}
              type="button"
              onClick={() => void onPlaySfx(sfx.id)}
              title={sfx.description}
              className="px-2.5 py-1 rounded-md bg-[#151722] hover:bg-amber-500/20 border border-white/10 hover:border-amber-500/40 text-[11px] text-slate-200 transition-colors"
            >
              {sfx.label}
            </button>
          ))}
          {customSfx.map((sfx) => (
            <button
              key={sfx.id}
              type="button"
              onClick={() => void onPlaySfx(sfx.id)}
              className="px-2.5 py-1 rounded-md bg-violet-600/15 hover:bg-violet-600/30 border border-violet-500/30 text-[11px] text-violet-200 transition-colors"
            >
              {sfx.name}
            </button>
          ))}
        </div>
      )}

      {/* Pending Mod Approval Queue Banner */}
      {pendingModReplies.length > 0 && (
        <div className="px-5 py-2.5 bg-amber-950/35 border-b border-amber-500/30 space-y-2 max-h-44 overflow-y-auto">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            <span>Mod Approval Queue ({pendingModReplies.length} pending AI replies)</span>
          </div>
          {pendingModReplies.map((item) => {
            const draft = modDrafts[item.id] ?? item.text;
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-2 bg-[#11121A] border border-white/10 rounded-lg p-2 text-xs"
              >
                <span className="text-[11px] text-slate-400 shrink-0">
                  To <strong className="text-slate-200">{item.inReplyToAuthor}</strong>:
                </span>
                <input
                  type="text"
                  value={draft}
                  onChange={(e) =>
                    setModDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  aria-label={`Edit queued reply to ${item.inReplyToAuthor}`}
                  className="flex-1 min-w-[200px] bg-[#151722] border border-white/10 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={() => void onApproveModReply(item.id, draft)}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1"
                >
                  <Check className="w-3 h-3" />
                  <span>Approve</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onDiscardModReply(item.id)}
                  className="px-2 py-1 rounded bg-white/5 hover:bg-rose-500/20 text-slate-300 hover:text-rose-200 inline-flex items-center gap-1"
                >
                  <X className="w-3 h-3" />
                  <span>Discard</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Clip Banner */}
      {recentClip && (
        <div className="px-5 py-2 bg-emerald-950/30 border-b border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Scissors className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-emerald-200 font-medium">Latest Clip:</span>
            <a
              href={recentClip.url}
              target="_blank"
              rel="noreferrer"
              className="text-white underline truncate inline-flex items-center gap-1 hover:text-emerald-200"
            >
              <span>{recentClip.url}</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <a
              href={recentClip.editUrl}
              target="_blank"
              rel="noreferrer"
              className="text-emerald-300 hover:text-white font-medium"
            >
              Trim on Twitch
            </a>
            <button
              type="button"
              onClick={() => setRecentClip(null)}
              className="text-slate-400 hover:text-white"
            >
              Hide
            </button>
          </div>
        </div>
      )}

      {/* Active Poll Banner */}
      {activePoll && !activePoll.closed && (
        <div className="px-5 py-2 bg-violet-950/35 border-b border-violet-500/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="min-w-0 flex-1 flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5 text-violet-300 shrink-0" />
            <span className="font-semibold text-violet-200 truncate">Poll: {activePoll.question}</span>
            <span className="text-slate-400 font-mono-tabular shrink-0">
              ({activePoll.totalVotes} votes · {activePoll.options.map((o) => `${o.id}:${o.votes}`).join(' / ')})
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleAction('end-poll', onEndPoll)}
            disabled={busyAction !== null}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/10 text-slate-200 hover:text-rose-200 text-xs font-medium inline-flex items-center gap-1 shrink-0"
          >
            <Square className="w-3 h-3" />
            <span>Close Poll</span>
          </button>
        </div>
      )}

      {/* Active Scramble / Boss Raid / Challenge Banners */}
      {activeScramble && !activeScramble.solvedBy && (
        <div className="px-5 py-2 bg-cyan-950/30 border-b border-cyan-500/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
            <span className="text-cyan-200 font-semibold">Word Scramble:</span>
            <span className="font-mono-tabular font-bold text-white tracking-wider">
              {activeScramble.scrambled}
            </span>
            <span className="text-slate-400 truncate">· Hint: {activeScramble.hint}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono-tabular text-cyan-300">
              +{activeScramble.rewardPoints} {settings.currencyName}
            </span>
            <button
              type="button"
              onClick={() => void handleAction('end-scramble', onEndScramble)}
              disabled={busyAction !== null}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-medium inline-flex items-center gap-1"
            >
              <Square className="w-3 h-3" />
              <span>End Round</span>
            </button>
          </div>
        </div>
      )}

      {activeBoss && !activeBoss.defeated && (
        <div className="px-5 py-2 bg-rose-950/30 border-b border-rose-500/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Swords className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span className="text-rose-200 font-semibold">{activeBoss.bossName}</span>
            <span className="font-mono-tabular text-white">
              {activeBoss.currentHp}/{activeBoss.maxHp} HP
            </span>
            <span className="text-slate-400">· Chat {prefix}attack to strike</span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-28 h-2 rounded-full bg-black/50 overflow-hidden">
              <div
                className="h-full bg-rose-500 transition-all duration-300"
                style={{
                  width: `${Math.max(0, Math.round((activeBoss.currentHp / Math.max(1, activeBoss.maxHp)) * 100))}%`,
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => void handleAction('end-boss', onEndBoss)}
              disabled={busyAction !== null}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-medium inline-flex items-center gap-1"
            >
              <Square className="w-3 h-3" />
              <span>End Raid</span>
            </button>
          </div>
        </div>
      )}

      {activeChallenge && (
        <div className="px-5 py-2 bg-indigo-950/35 border-b border-indigo-500/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Zap className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
            <span className="text-indigo-200 font-semibold shrink-0">{activeChallenge.title}:</span>
            <span className="text-slate-300 truncate">{activeChallenge.prompt}</span>
            <span className="font-mono-tabular text-indigo-200 shrink-0">
              {activeChallenge.status === 'completed'
                ? `Done${activeChallenge.completedBy ? ` · ${activeChallenge.completedBy}` : ''}`
                : activeChallenge.kind === 'reward'
                  ? `By ${activeChallenge.viewerDisplayName || 'Viewer'}`
                  : activeChallenge.title === 'Quick Math Sprint'
                    ? `${activeChallenge.progressCount}/${activeChallenge.goalCount} · Answer in chat`
                    : `${activeChallenge.progressCount}/${activeChallenge.goalCount} · Type "${activeChallenge.expectedResponse}"`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeChallenge.status === 'active' && (
              <button
                type="button"
                onClick={() => void handleAction('complete-challenge', onCompleteChallenge)}
                disabled={busyAction !== null}
                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-xs font-medium inline-flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                <span>Mark Complete</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleAction('cancel-challenge', onCancelChallenge)}
              disabled={busyAction !== null}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-medium inline-flex items-center gap-1"
            >
              <Square className="w-3 h-3" />
              <span>
                {activeChallenge.kind === 'reward' && activeChallenge.status === 'active' && (activeChallenge.refundCost ?? 0) > 0
                  ? 'Refund Points'
                  : 'End'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Active Prediction, Giveaway & Heist Banners */}
      {activePrediction && activePrediction.status !== 'resolved' && activePrediction.status !== 'cancelled' && (
        <div className="px-5 py-2 bg-amber-950/30 border-b border-amber-500/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Trophy className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span className="text-amber-200 font-semibold truncate">
              Prediction ({activePrediction.status}): {activePrediction.question}
            </span>
          </div>
          <span className="font-mono-tabular text-amber-200 shrink-0">
            [1] {activePrediction.options[0]?.totalPoints ?? 0} vs [2] {activePrediction.options[1]?.totalPoints ?? 0}{' '}
            {settings.currencyName}
          </span>
        </div>
      )}

      {activeGiveaway && activeGiveaway.active && (
        <div className="px-5 py-2 bg-emerald-950/30 border-b border-emerald-500/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span className="text-emerald-200 font-semibold truncate">
              Giveaway: {activeGiveaway.title}
            </span>
            <span className="text-slate-400">· Chat {activeGiveaway.keyword} to enter</span>
          </div>
          <span className="font-mono-tabular text-emerald-300 shrink-0">
            {activeGiveaway.entries.length} entries
          </span>
        </div>
      )}

      {activeHeist && activeHeist.status === 'recruiting' && (
        <div className="px-5 py-2 bg-violet-950/30 border-b border-violet-500/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Swords className="w-3.5 h-3.5 text-violet-300 shrink-0" />
            <span className="text-violet-200 font-semibold">
              Chat Heist Recruiting! ({activeHeist.participants.length} crew)
            </span>
            <span className="text-slate-400">· Chat {prefix}heist &lt;amount&gt; to join</span>
          </div>
        </div>
      )}

      {/* Active Trivia Banner (if active) */}
      {activeTrivia && !activeTrivia.answeredBy && (
        <div className="px-5 py-2.5 bg-blue-950/35 border-b border-blue-500/25 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-blue-300">
              Active Trivia · {activeTrivia.category} · +{activeTrivia.rewardPoints} {settings.currencyName}
            </p>
            <p className="text-sm text-white truncate">{activeTrivia.question}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleAction('hint', onSendTriviaHint)}
              disabled={busyAction !== null}
              className="px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/35 text-blue-200 text-xs font-medium inline-flex items-center gap-1"
            >
              <Lightbulb className="w-3 h-3" />
              <span>Hint</span>
            </button>
            <button
              type="button"
              onClick={() => void handleAction('end-trivia', onEndTrivia)}
              disabled={busyAction !== null}
              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/10 text-slate-200 hover:text-rose-200 text-xs font-medium inline-flex items-center gap-1"
            >
              <Square className="w-3 h-3" />
              <span>End</span>
            </button>
          </div>
        </div>
      )}

      {/* Chat Log Stream */}
      <div ref={feedContainerRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
        {filteredLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-3">
            <Dices className="w-9 h-9 text-violet-400/70" />
            <h2 className="text-base font-semibold text-white">
              {chatLogs.length === 0 ? 'Chat Feed Ready' : `No ${platformFilter} messages yet`}
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              {chatLogs.length === 0
                ? 'Simulate a viewer message, speak as Bruiser directly, or join a live channel to see real-time co-host banter.'
                : 'Switch the platform filter back to All to view messages from other channels.'}
            </p>
            {chatLogs.length === 0 && (
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    void runQuickPrompt(
                      `${prefix}bot Roast my aim and tell me what game we should play next`,
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-violet-200 transition-colors"
                >
                  Try {prefix}bot prompt
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runQuickPrompt(`@${settings.botName} are you ready for tonight's stream?`)
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-200 transition-colors"
                >
                  Mention @{settings.botName}
                </button>
                <button
                  type="button"
                  onClick={() => void runQuickPrompt(`${prefix}ping`)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 transition-colors"
                >
                  Test {prefix}ping
                </button>
              </div>
            )}
          </div>
        ) : (
          filteredLogs.map((entry) => (
            <div
              key={entry.id}
              className={`px-4 py-2.5 rounded-xl border transition-colors ${
                entry.isBot
                  ? 'bg-violet-950/25 border-violet-500/25'
                  : 'bg-[#151722] border-white/6'
              }`}
            >
              <div className="flex items-center justify-between gap-3 mb-1">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`font-semibold ${
                      entry.isBot
                        ? 'text-violet-300'
                        : entry.role === 'broadcaster'
                          ? 'text-rose-300'
                          : entry.role === 'moderator'
                            ? 'text-emerald-300'
                            : 'text-blue-300'
                    }`}
                  >
                    {entry.author}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-400 capitalize">{entry.platform}</span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-400 capitalize">{entry.role}</span>
                  {entry.isBot && entry.tokens > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">
                        ·
                      </span>
                      <span className="font-mono-tabular text-slate-400">
                        {entry.tokens} tok · {Math.round(entry.latencyMs)}ms
                      </span>
                    </>
                  )}
                </div>
                <span className="font-mono-tabular text-[11px] text-slate-500">
                  {new Date(entry.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>
              <p className="text-sm text-slate-100 leading-relaxed break-words">{entry.text}</p>
            </div>
          ))
        )}
      </div>

      {/* Interactive Chat Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-4 py-3 border-t border-white/8 bg-[#0D0E15] space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex items-center gap-1 bg-[#151722] p-0.5 rounded-lg border border-white/8">
            <button
              type="button"
              onClick={() => setComposerMode('viewer')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                composerMode === 'viewer'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Simulate Viewer
            </button>
            <button
              type="button"
              onClick={() => setComposerMode('bruiser')}
              className={`px-2.5 py-1 rounded-md font-medium inline-flex items-center gap-1.5 transition-colors ${
                composerMode === 'bruiser'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Megaphone className="w-3 h-3" />
              <span>Say as {settings.botName}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {composerMode === 'bruiser' && (
              <div className="flex items-center gap-3">
                <select
                  value={sayExpression}
                  onChange={(e) => setSayExpression(e.target.value as AvatarExpression)}
                  aria-label="Co-host expression"
                  className="bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  <option value="speaking">Speaking</option>
                  <option value="hyped">Hyped</option>
                  <option value="sarcastic">Sarcastic</option>
                  <option value="alert">Alert</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={broadcastToChat}
                    onChange={(e) => setBroadcastToChat(e.target.checked)}
                    className="accent-blue-500"
                  />
                  <span>Also post to connected chat</span>
                </label>
              </div>
            )}

            <button
              type="button"
              onClick={toggleHandsFreeVoice}
              title={
                speechSupported
                  ? `Listen continuously for "clip that" or "Hey ${settings.botName} ..."`
                  : 'Browser SpeechRecognition requires Chrome, Edge, or Brave'
              }
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                handsFreeActive
                  ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-200'
                  : 'bg-[#151722] hover:bg-white/10 border-white/10 text-slate-300'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${handsFreeActive ? 'text-emerald-400 animate-pulse' : 'text-slate-400'}`} />
              <span>{handsFreeActive ? 'Hands-Free Listening' : 'Voice Cmds'}</span>
            </button>
          </div>
        </div>

        {(voiceFeedback || interimTranscript) && (
          <div className="flex items-center justify-between gap-3 text-[11px] text-slate-300 bg-[#151722] border border-white/8 rounded-lg px-3 py-1.5">
            <span className="truncate">
              {interimTranscript ? `Hearing: "${interimTranscript}"` : voiceFeedback}
            </span>
            {voiceFeedback && !listeningMic && !handsFreeActive && (
              <button
                type="button"
                onClick={() => setVoiceFeedback(null)}
                className="text-slate-400 hover:text-white shrink-0"
              >
                Dismiss
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          {composerMode === 'viewer' && (
            <>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                aria-label="Sender username"
                placeholder="Username"
                className="w-28 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
              />
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as ViewerProfile['role'])}
                aria-label="Sender role"
                className="bg-[#151722] border border-white/10 rounded-lg px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
              >
                <option value="viewer">Viewer</option>
                <option value="subscriber">Sub</option>
                <option value="vip">VIP</option>
                <option value="moderator">Mod</option>
                <option value="broadcaster">Host</option>
              </select>
            </>
          )}

          <input
            type="text"
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            placeholder={
              composerMode === 'bruiser'
                ? `Type a line for ${settings.botName} to speak on stream & OBS...`
                : `Send chat message, ${prefix}bot <prompt>, ${prefix}clip, or @${settings.botName}...`
            }
            className="flex-1 min-w-[200px] bg-[#151722] border border-white/10 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500"
          />

          <button
            type="button"
            onClick={toggleVoiceMic}
            title={
              speechSupported
                ? listeningMic
                  ? 'Stop voice dictation'
                  : 'Push-to-talk voice dictation (also recognizes "clip that")'
                : 'Browser SpeechRecognition requires Chrome, Edge, or Brave'
            }
            aria-label="Push-to-talk microphone"
            className={`p-2 rounded-lg border transition-colors shrink-0 ${
              listeningMic
                ? 'bg-rose-600 border-rose-500 text-white animate-pulse'
                : 'bg-[#151722] hover:bg-white/10 border-white/10 text-slate-300'
            }`}
          >
            {listeningMic ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            type="submit"
            disabled={sending || !messageText.trim()}
            className={`px-4 py-2 rounded-lg disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
              composerMode === 'bruiser'
                ? 'bg-blue-600 hover:bg-blue-500'
                : 'bg-violet-600 hover:bg-violet-500'
            }`}
          >
            {composerMode === 'bruiser' ? (
              <Megaphone className="w-3.5 h-3.5" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>
              {sending ? 'Sending...' : composerMode === 'bruiser' ? 'Speak' : 'Send'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
