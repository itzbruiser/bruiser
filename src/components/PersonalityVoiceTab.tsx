import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Gift,
  Mic,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import { DEFAULT_EVENTSUB_CONFIG } from '../../server/utils/logic.ts';
import { BUILT_IN_SFX } from '../utils/sfx.ts';
import { AvatarStage } from './AvatarStage.tsx';
import { SectionSubNav } from './SectionSubNav.tsx';
import { TtsFilterPanel } from './TtsFilterPanel.tsx';
import {
  AVATAR_OPTIONS,
  type AiProviderId,
  type AudioOutputTarget,
  type AvatarExpression,
  type BruiserSettings,
  type CustomSoundEffect,
  type EventSubConfig,
  type OverlayLayout,
  type PersonalityPreset,
  type ResponseLength,
  type TtsVoiceName,
  type TwitchRewardMapping,
} from '../types/bruiser.ts';

interface PersonalityVoiceTabProps {
  settings: BruiserSettings;
  currentExpression: AvatarExpression;
  layouts: OverlayLayout[];
  obsScenes: string[];
  customSfx: CustomSoundEffect[];
  rewardMappings: TwitchRewardMapping[];
  twitchConnected: boolean;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onTestVoice: (text?: string) => Promise<{ engine: 'gemini' | 'browser'; voice: string } | void>;
  onPreviewExpression: (expr: AvatarExpression) => Promise<void>;
  onSaveRewardMapping: (
    mapping: Omit<TwitchRewardMapping, 'id'> & { id?: number },
  ) => Promise<void>;
  onDeleteRewardMapping: (id: number) => Promise<void>;
}

const PERSONALITIES: Array<{ id: PersonalityPreset; label: string; summary: string }> = [
  { id: 'funny', label: 'Funny', summary: 'Sharp jokes, comedic timing, playful banter' },
  { id: 'sarcastic', label: 'Sarcastic', summary: 'Deadpan wit and affectionate eye-rolls' },
  { id: 'friendly', label: 'Friendly', summary: 'Warm, hype-building, welcomes every chatter' },
  { id: 'chaotic', label: 'Chaotic', summary: 'Wild tangents and dramatic energy spikes' },
  { id: 'intelligent', label: 'Intelligent', summary: 'Strategic insights, trivia, clever observations' },
  { id: 'competitive', label: 'Competitive', summary: 'Clutch shot-caller energy and scoreboard focus' },
  { id: 'savage', label: 'Savage', summary: 'Bold roasts strictly within platform rules' },
  { id: 'custom', label: 'Custom', summary: 'Define your own bespoke co-host persona' },
];

const VOICES: Array<{ id: TtsVoiceName; tone: string }> = [
  { id: 'Fenrir', tone: 'Deep, punchy hype co-host' },
  { id: 'Puck', tone: 'Fast, upbeat playful banter' },
  { id: 'Kore', tone: 'Crisp, expressive broadcast host' },
  { id: 'Charon', tone: 'Smooth, dry sarcastic baritone' },
  { id: 'Zephyr', tone: 'Warm, relaxed conversational tone' },
];

const AUDIO_TARGETS: Array<{ id: AudioOutputTarget; label: string; hint: string }> = [
  { id: 'studio', label: 'Studio Only', hint: 'Plays in this browser tab; OBS stays silent' },
  { id: 'obs', label: 'OBS Overlay Only', hint: 'Routes audio cleanly to OBS Browser Source' },
  { id: 'both', label: 'Both Studio & OBS', hint: 'Monitor here and in OBS (may echo if unmuted)' },
];

const MAX_UPLOAD_BYTES = 1_400_000;

export function PersonalityVoiceTab({
  settings,
  currentExpression,
  layouts,
  obsScenes,
  customSfx,
  rewardMappings,
  twitchConnected,
  onUpdateSettings,
  onTestVoice,
  onPreviewExpression,
  onSaveRewardMapping,
  onDeleteRewardMapping,
}: PersonalityVoiceTabProps) {
  const [subTab, setSubTab] = useState<'persona' | 'voice' | 'avatar'>('persona');
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceTestNote, setVoiceTestNote] = useState<string | null>(null);
  const [voiceTestLine, setVoiceTestLine] = useState(
    'Chat, lock in! We are not losing this match on my watch.',
  );

  // Local drafts for debounced text inputs & sliders
  const [customPromptDraft, setCustomPromptDraft] = useState(settings.customPersonalityPrompt);
  const [botNameDraft, setBotNameDraft] = useState(settings.botName);
  const [ttsStyleDraft, setTtsStyleDraft] = useState(settings.ttsStyle);
  const [ollamaModelDraft, setOllamaModelDraft] = useState(settings.ollamaModel || 'llama3.2');
  const [spontaneousDraft, setSpontaneousDraft] = useState(Math.round(settings.spontaneousChance * 100));
  const [ttsFreqDraft, setTtsFreqDraft] = useState(Math.round(settings.ttsSpeakingFreq * 100));
  const [wakeWordDraft, setWakeWordDraft] = useState(settings.voiceWakeWord || '');
  const [voiceCdDraft, setVoiceCdDraft] = useState(settings.voiceCmdCooldownSec ?? 5);

  const [savedPrompt, setSavedPrompt] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showEventSubRules, setShowEventSubRules] = useState(false);

  // Mic Calibration state
  const [micDevices, setMicDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [testingMic, setTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micRafRef = useRef<number | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);

  // Twitch Channel Points Sync & Action Mapper
  const [syncedTwitchRewards, setSyncedTwitchRewards] = useState<
    Array<{ id: string; title: string; cost: number; enabled: boolean }>
  >([]);
  const [syncingRewards, setSyncingRewards] = useState(false);
  const [rewardSyncNote, setRewardSyncNote] = useState<string | null>(null);
  const [mapRewardTitle, setMapRewardTitle] = useState('');
  const [mapActionType, setMapActionType] =
    useState<TwitchRewardMapping['actionType']>('ai_shoutout');
  const [mapActionTarget, setMapActionTarget] = useState('');

  const [providerStatus, setProviderStatus] = useState<{
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    ollamaAvailable: boolean;
    ollamaModels: string[];
    ollamaBaseUrl: string;
  } | null>(null);
  const [checkingProviders, setCheckingProviders] = useState(false);

  const debounceTimersRef = useRef<Record<string, number>>({});

  const debouncedSave = (key: string, patch: Partial<BruiserSettings>, delayMs = 350) => {
    if (debounceTimersRef.current[key]) {
      window.clearTimeout(debounceTimersRef.current[key]);
    }
    debounceTimersRef.current[key] = window.setTimeout(() => {
      delete debounceTimersRef.current[key];
      void onUpdateSettings(patch);
    }, delayMs);
  };

  useEffect(() => {
    setCustomPromptDraft(settings.customPersonalityPrompt);
  }, [settings.customPersonalityPrompt]);

  useEffect(() => {
    setBotNameDraft(settings.botName);
  }, [settings.botName]);

  useEffect(() => {
    setTtsStyleDraft(settings.ttsStyle);
  }, [settings.ttsStyle]);

  useEffect(() => {
    setOllamaModelDraft(settings.ollamaModel || 'llama3.2');
  }, [settings.ollamaModel]);

  useEffect(() => {
    setSpontaneousDraft(Math.round(settings.spontaneousChance * 100));
  }, [settings.spontaneousChance]);

  useEffect(() => {
    setTtsFreqDraft(Math.round(settings.ttsSpeakingFreq * 100));
  }, [settings.ttsSpeakingFreq]);

  useEffect(() => {
    setWakeWordDraft(settings.voiceWakeWord || '');
  }, [settings.voiceWakeWord]);

  useEffect(() => {
    setVoiceCdDraft(settings.voiceCmdCooldownSec ?? 5);
  }, [settings.voiceCmdCooldownSec]);

  const stopMicTest = () => {
    if (micRafRef.current !== null) {
      window.cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    if (micCtxRef.current) {
      void micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    setTestingMic(false);
    setMicLevel(0);
  };

  useEffect(() => {
    return () => {
      stopMicTest();
      for (const timer of Object.values(debounceTimersRef.current)) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const loadMicDevices = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const inputs = devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${i + 1}`,
        }));
      setMicDevices(inputs);
    } catch {
      // Ignore permission errors until mic test is clicked
    }
  };

  const toggleMicTest = async () => {
    setMicError(null);
    if (testingMic) {
      stopMicTest();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone access is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedMicId ? { deviceId: { exact: selectedMicId } } : true,
      });
      micStreamRef.current = stream;
      await loadMicDevices();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        stopMicTest();
        return;
      }
      const ctx = new AudioCtx();
      micCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      setTestingMic(true);
      const tick = () => {
        if (!micStreamRef.current) return;
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i += 1) {
          const v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        setMicLevel(Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 320)));
        micRafRef.current = window.requestAnimationFrame(tick);
      };
      micRafRef.current = window.requestAnimationFrame(tick);
    } catch {
      setMicError('Could not access microphone. Check browser mic permissions.');
      stopMicTest();
    }
  };

  const loadProviderStatus = async () => {
    setCheckingProviders(true);
    try {
      const res = await fetch('/api/providers/status');
      if (res.ok) {
        setProviderStatus(
          (await res.json()) as {
            geminiConfigured: boolean;
            openaiConfigured: boolean;
            ollamaAvailable: boolean;
            ollamaModels: string[];
            ollamaBaseUrl: string;
          },
        );
      }
    } finally {
      setCheckingProviders(false);
    }
  };

  useEffect(() => {
    void loadProviderStatus();
    void loadMicDevices();
  }, []);

  const handleSaveCustomPrompt = async () => {
    await onUpdateSettings({ customPersonalityPrompt: customPromptDraft });
    setSavedPrompt(true);
    window.setTimeout(() => setSavedPrompt(false), 1800);
  };

  const handleRunVoiceTest = async () => {
    setTestingVoice(true);
    setVoiceTestNote(null);
    try {
      const result = await onTestVoice(voiceTestLine);
      if (result) {
        setVoiceTestNote(
          result.engine === 'gemini'
            ? `Played with ${result.voice} via Gemini TTS.`
            : `Played with ${result.voice} profile via Browser Voice fallback.`,
        );
      }
    } finally {
      setTestingVoice(false);
    }
  };

  const handleSyncTwitchRewards = async () => {
    setSyncingRewards(true);
    setRewardSyncNote(null);
    try {
      const res = await fetch('/api/twitch/channel-points');
      const data = (await res.json()) as {
        rewards?: Array<{ id: string; title: string; cost: number; enabled: boolean }>;
        error?: string;
      };
      if (!res.ok) {
        setRewardSyncNote(data.error || 'Could not fetch Twitch Channel Points rewards.');
        return;
      }
      const list = data.rewards || [];
      setSyncedTwitchRewards(list);
      setRewardSyncNote(
        list.length > 0
          ? `Synced ${list.length} Twitch Channel Points rewards.`
          : 'No custom Channel Points rewards found on this Twitch account.',
      );
    } finally {
      setSyncingRewards(false);
    }
  };

  const handleAddRewardMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mapRewardTitle.trim()) return;
    await onSaveRewardMapping({
      rewardTitle: mapRewardTitle.trim(),
      actionType: mapActionType,
      actionTarget: mapActionTarget.trim(),
      enabled: true,
    });
    setMapRewardTitle('');
    setMapActionTarget('');
  };

  const handleUpdateEventSubRule = (
    key: keyof EventSubConfig,
    patch: Partial<EventSubConfig[keyof EventSubConfig]>,
  ) => {
    const base = settings.eventSubConfig || DEFAULT_EVENTSUB_CONFIG;
    const next: EventSubConfig = {
      ...base,
      [key]: { ...base[key], ...patch },
    };
    void onUpdateSettings({ eventSubConfig: next });
  };

  const handleAvatarUpload = (
    slot: 'idle' | 'talking' | 'hyped' | 'sarcastic' | 'alert',
    file: File | undefined,
  ) => {
    setUploadError(null);
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setUploadError('Please upload a PNG, JPG, WebP, or GIF image.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError('Image must be under 1.4 MB for smooth OBS & SQLite syncing.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const fieldMap: Record<typeof slot, keyof BruiserSettings> = {
        idle: 'customAvatarIdleUrl',
        talking: 'customAvatarTalkingUrl',
        hyped: 'customAvatarHypedUrl',
        sarcastic: 'customAvatarSarcasticUrl',
        alert: 'customAvatarAlertUrl',
      };
      void onUpdateSettings({
        avatarId: 'custom',
        [fieldMap[slot]]: reader.result,
      } as Partial<BruiserSettings>);
    };
    reader.readAsDataURL(file);
  };

  const activeProvider: AiProviderId = settings.aiProvider || 'gemini';
  const hasCustomAvatar = Boolean(
    settings.customAvatarIdleUrl ||
      settings.customAvatarTalkingUrl ||
      settings.customAvatarHypedUrl ||
      settings.customAvatarSarcasticUrl ||
      settings.customAvatarAlertUrl,
  );
  const eventSubConfig = settings.eventSubConfig || DEFAULT_EVENTSUB_CONFIG;

  return (
    <div className="space-y-5">
      <SectionSubNav
        ariaLabel="Personality and voice sections"
        activeId={subTab}
        onChange={setSubTab}
        items={[
          { id: 'persona', label: 'Identity & Persona' },
          { id: 'voice', label: 'Voice, TTS & Mic' },
          { id: 'avatar', label: 'Animated Avatar & PNGTuber' },
        ]}
      />

      {/* Personality Engine */}
      {subTab === 'persona' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">AI Personality System</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Choose an AI provider, model, and co-host persona for {settings.botName}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-400" htmlFor="ai-provider-select">
                AI Provider
              </label>
              <select
                id="ai-provider-select"
                value={activeProvider}
                onChange={(e) =>
                  void onUpdateSettings({ aiProvider: e.target.value as AiProviderId })
                }
                className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
              >
                <option value="gemini">Google Gemini (Cloud)</option>
                <option value="ollama">Ollama (Free Local - No Key)</option>
                <option value="openai">OpenAI (Cloud)</option>
              </select>
            </div>

            {activeProvider === 'gemini' && (
              <div className="flex items-center gap-2">
                <label className="text-xs text-slate-400" htmlFor="gemini-model-select">
                  Model
                </label>
                <select
                  id="gemini-model-select"
                  value={settings.model}
                  onChange={(e) => void onUpdateSettings({ model: e.target.value })}
                  className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                >
                  <option value="gemma-4-26b-a4b-it">gemma-4-26b-a4b-it (Gemma 4 26B MoE)</option>
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Balanced Co-Host)</option>
                  <option value="gemini-helium">gemini-helium (Ultra-Fast Chat)</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (High Volume)</option>
                </select>
              </div>
            )}

            {activeProvider === 'ollama' && (
              <div className="flex items-center gap-2">
                <label className="text-xs text-slate-400" htmlFor="ollama-model-input">
                  Ollama Model
                </label>
                {providerStatus && providerStatus.ollamaModels.length > 0 ? (
                  <select
                    id="ollama-model-input"
                    value={ollamaModelDraft || providerStatus.ollamaModels[0]}
                    onChange={(e) => {
                      setOllamaModelDraft(e.target.value);
                      void onUpdateSettings({ ollamaModel: e.target.value });
                    }}
                    className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                  >
                    {providerStatus.ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="ollama-model-input"
                    type="text"
                    value={ollamaModelDraft}
                    onChange={(e) => {
                      setOllamaModelDraft(e.target.value);
                      debouncedSave('ollamaModel', { ollamaModel: e.target.value });
                    }}
                    className="w-36 bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                    placeholder="llama3.2"
                  />
                )}
                <button
                  type="button"
                  onClick={() => void loadProviderStatus()}
                  disabled={checkingProviders}
                  title="Refresh local Ollama models"
                  className="p-2 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-slate-300 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingProviders ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}

            {activeProvider === 'openai' && (
              <div className="flex items-center gap-2">
                <label className="text-xs text-slate-400" htmlFor="openai-model-select">
                  Model
                </label>
                <select
                  id="openai-model-select"
                  value={settings.model.startsWith('gpt-') ? settings.model : 'gpt-4o-mini'}
                  onChange={(e) => void onUpdateSettings({ model: e.target.value })}
                  className="bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                >
                  <option value="gpt-4o-mini">gpt-4o-mini</option>
                  <option value="gpt-4.1-mini">gpt-4.1-mini</option>
                  <option value="gpt-4o">gpt-4o</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {providerStatus && activeProvider === 'gemini' && !providerStatus.geminiConfigured && (
          <div className="rounded-xl bg-[#151722] border border-amber-500/30 px-4 py-3 text-xs text-amber-200 leading-relaxed">
            <strong>No GEMINI_API_KEY in .env yet.</strong> Get a free Gemini key at{' '}
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="underline text-amber-100"
            >
              aistudio.google.com/apikey
            </a>
            , or switch <strong>AI Provider</strong> above to <strong>Ollama (Free Local - No Key)</strong> to run free AI on your PC with zero keys.
          </div>
        )}

        {providerStatus && activeProvider === 'ollama' && !providerStatus.ollamaAvailable && (
          <div className="rounded-xl bg-[#151722] border border-blue-500/30 px-4 py-3 text-xs text-slate-300 leading-relaxed">
            Ollama is not detected at{' '}
            <span className="font-mono-tabular text-blue-300">{providerStatus.ollamaBaseUrl}</span>. Install{' '}
            <a
              href="https://ollama.com"
              target="_blank"
              rel="noreferrer"
              className="underline text-blue-300"
            >
              ollama.com
            </a>
            , run <span className="font-mono-tabular text-white">ollama pull llama3.2</span>, then click refresh.
          </div>
        )}

        {providerStatus && activeProvider === 'openai' && !providerStatus.openaiConfigured && (
          <div className="rounded-xl bg-[#151722] border border-amber-500/30 px-4 py-3 text-xs text-amber-200 leading-relaxed">
            Add <span className="font-mono-tabular">OPENAI_API_KEY</span> to your{' '}
            <span className="font-mono-tabular">.env</span> file and restart the server.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PERSONALITIES.map((p) => {
            const active = settings.personalityPreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => void onUpdateSettings({ personalityPreset: p.id })}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  active
                    ? 'bg-violet-600/15 border-violet-500 text-white'
                    : 'bg-[#151722] border-white/8 text-slate-300 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm font-semibold">{p.label}</span>
                  {active && <Check className="w-4 h-4 text-violet-400" />}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{p.summary}</p>
              </button>
            );
          })}
        </div>

        {settings.personalityPreset === 'custom' && (
          <div className="space-y-2.5 pt-2">
            <label className="block text-xs font-medium text-slate-300" htmlFor="custom-persona-input">
              Custom Personality Instructions
            </label>
            <textarea
              id="custom-persona-input"
              rows={3}
              value={customPromptDraft}
              onChange={(e) => setCustomPromptDraft(e.target.value)}
              className="w-full bg-[#151722] border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-violet-500"
              placeholder="Describe how Bruiser should talk, joke, and interact with your community..."
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveCustomPrompt}
                className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors"
              >
                {savedPrompt ? 'Saved Personality' : 'Save Custom Personality'}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-3 border-t border-white/8">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300" htmlFor="bot-name-input">
              Co-Host Bot Name <span className="text-slate-500 font-normal">(App: Bruiser AI)</span>
            </label>
            <input
              id="bot-name-input"
              type="text"
              value={botNameDraft}
              onChange={(e) => {
                setBotNameDraft(e.target.value);
                debouncedSave('botName', { botName: e.target.value || 'Bruiser' });
              }}
              placeholder="Bruiser"
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500"
            />
            <p className="text-[11px] text-slate-500">
              Chat triggers: <span className="font-mono-tabular text-slate-300">!{(botNameDraft.trim() || 'bruiser').toLowerCase().replace(/[^a-z0-9]/g, '') || 'bruiser'}</span>, <span className="font-mono-tabular text-slate-300">@{botNameDraft.trim() || 'Bruiser'}</span>, or <span className="font-mono-tabular text-slate-300">!bot</span>
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-300" htmlFor="spontaneous-slider">
                Spontaneous Chat Rate
              </label>
              <span className="font-mono-tabular text-violet-300">{spontaneousDraft}%</span>
            </div>
            <input
              id="spontaneous-slider"
              type="range"
              min={0}
              max={100}
              value={spontaneousDraft}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSpontaneousDraft(v);
                debouncedSave('spontaneousChance', { spontaneousChance: v / 100 }, 250);
              }}
              className="w-full accent-violet-500"
            />
            <p className="text-[11px] text-slate-500">0% = Mentions & commands only</p>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">Response Length</label>
            <div className="grid grid-cols-3 gap-1.5 bg-[#151722] p-1 rounded-lg border border-white/8">
              {(['short', 'balanced', 'detailed'] as ResponseLength[]).map((len) => (
                <button
                  key={len}
                  type="button"
                  onClick={() => void onUpdateSettings({ responseLength: len })}
                  className={`py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                    settings.responseLength === len
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {len}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Twitch EventSub Per-Event Rules & Channel Points Mapper */}
        <div className="pt-3 border-t border-white/8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-white">
                Twitch Live Alert Reactions (EventSub) &amp; Channel Points
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Configure per-event thresholds, custom prompt templates, SFX triggers, and Channel Points actions.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowEventSubRules((prev) => !prev)}
                className="px-3 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-xs text-slate-200 inline-flex items-center gap-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-violet-400" />
                <span>Event Rules &amp; Channel Points</span>
                {showEventSubRules ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    twitchEventSubEnabled: settings.twitchEventSubEnabled === false,
                  })
                }
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  settings.twitchEventSubEnabled !== false
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                    : 'bg-[#151722] border-white/10 text-slate-400'
                }`}
              >
                {settings.twitchEventSubEnabled !== false ? 'EventSub Alerts On' : 'EventSub Alerts Off'}
              </button>
            </div>
          </div>

          {showEventSubRules && (
            <div className="space-y-4 rounded-xl bg-[#0D0E15] border border-white/8 p-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(
                  [
                    { key: 'follow', label: 'New Follow', hasMin: false, minLabel: '' },
                    { key: 'subscribe', label: 'New Subscribe', hasMin: false, minLabel: '' },
                    { key: 'gift_sub', label: 'Gift Subs', hasMin: true, minLabel: 'Min Gifts' },
                    { key: 'cheer', label: 'Bits / Cheer', hasMin: true, minLabel: 'Min Bits' },
                    { key: 'raid', label: 'Incoming Raid', hasMin: true, minLabel: 'Min Raiders' },
                    { key: 'redemption', label: 'Channel Points', hasMin: false, minLabel: '' },
                  ] as Array<{
                    key: keyof EventSubConfig;
                    label: string;
                    hasMin: boolean;
                    minLabel: string;
                  }>
                ).map((item) => {
                  const rule = eventSubConfig[item.key];
                  return (
                    <div
                      key={item.key}
                      className="rounded-lg bg-[#151722] border border-white/8 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">{item.label}</span>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateEventSubRule(item.key, { enabled: !rule.enabled })
                          }
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            rule.enabled
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              : 'bg-white/5 border-white/10 text-slate-400'
                          }`}
                        >
                          {rule.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.hasMin && (
                          <label className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <span>{item.minLabel}:</span>
                            <input
                              type="number"
                              min={1}
                              value={rule.minThreshold ?? 1}
                              onChange={(e) =>
                                handleUpdateEventSubRule(item.key, {
                                  minThreshold: Math.max(1, Number(e.target.value)),
                                })
                              }
                              className="w-16 bg-[#0D0E15] border border-white/10 rounded px-2 py-1 text-xs font-mono-tabular text-white"
                            />
                          </label>
                        )}
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <span>SFX:</span>
                          <select
                            value={rule.sfxId || ''}
                            onChange={(e) =>
                              handleUpdateEventSubRule(item.key, { sfxId: e.target.value })
                            }
                            className="bg-[#0D0E15] border border-white/10 rounded px-2 py-1 text-xs text-slate-200"
                          >
                            <option value="">None</option>
                            {BUILT_IN_SFX.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                            {customSfx.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <input
                        type="text"
                        value={rule.promptTemplate}
                        onChange={(e) =>
                          handleUpdateEventSubRule(item.key, { promptTemplate: e.target.value })
                        }
                        aria-label={`${item.label} AI prompt template`}
                        placeholder="Prompt template using {user}, {amount}, {reward}..."
                        className="w-full bg-[#0D0E15] border border-white/10 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  );
                })}
              </div>

              {/* Twitch Channel Points Auto-Sync & Action Mapping */}
              <div className="pt-3 border-t border-white/8 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                      <Gift className="w-3.5 h-3.5 text-violet-400" />
                      <span>Twitch Channel Points Action Mapper</span>
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Map Twitch Channel Point redemptions to SFX, OBS scenes, overlay layouts, clips, trivia, or TTS.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSyncTwitchRewards()}
                    disabled={syncingRewards || !twitchConnected}
                    title={
                      twitchConnected
                        ? 'Pull custom Channel Points rewards from your Twitch account'
                        : 'Link your Twitch account first to auto-sync rewards'
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 disabled:opacity-50 border border-white/10 text-xs text-slate-200 inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3 h-3 text-violet-400 ${syncingRewards ? 'animate-spin' : ''}`} />
                    <span>Sync Rewards from Twitch</span>
                  </button>
                </div>

                {rewardSyncNote && <p className="text-[11px] text-violet-300">{rewardSyncNote}</p>}

                {syncedTwitchRewards.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {syncedTwitchRewards.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setMapRewardTitle(r.title)}
                        className="px-2.5 py-1 rounded-md bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/30 text-[11px] text-violet-200"
                      >
                        {r.title} ({r.cost} pts)
                      </button>
                    ))}
                  </div>
                )}

                {rewardMappings.length > 0 && (
                  <div className="space-y-1.5">
                    {rewardMappings.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between gap-2 bg-[#151722] border border-white/8 rounded-lg px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-white">{m.rewardTitle}</span>
                          <span className="text-slate-500 mx-1.5">→</span>
                          <span className="text-violet-300">{m.actionType}</span>
                          {m.actionTarget && (
                            <span className="text-slate-400 ml-1">({m.actionTarget})</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void onDeleteRewardMapping(m.id)}
                          aria-label={`Delete mapping ${m.rewardTitle}`}
                          className="p-1 text-slate-500 hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddRewardMapping} className="grid grid-cols-1 md:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={mapRewardTitle}
                    onChange={(e) => setMapRewardTitle(e.target.value)}
                    placeholder="Twitch reward title (e.g. Hydrate)"
                    className="md:col-span-4 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  />
                  <select
                    value={mapActionType}
                    onChange={(e) =>
                      setMapActionType(e.target.value as TwitchRewardMapping['actionType'])
                    }
                    className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="ai_shoutout">AI Shoutout</option>
                    <option value="tts_read">Read User Prompt (TTS)</option>
                    <option value="play_sfx">Play Sound Effect</option>
                    <option value="switch_layout">Switch Overlay Layout</option>
                    <option value="obs_scene">Switch OBS Scene</option>
                    <option value="start_trivia">Start AI Trivia</option>
                    <option value="create_clip">Create Twitch Clip</option>
                  </select>
                  {mapActionType === 'play_sfx' ? (
                    <select
                      value={mapActionTarget}
                      onChange={(e) => setMapActionTarget(e.target.value)}
                      className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="">Select SFX...</option>
                      {BUILT_IN_SFX.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                      {customSfx.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : mapActionType === 'switch_layout' ? (
                    <select
                      value={mapActionTarget}
                      onChange={(e) => setMapActionTarget(e.target.value)}
                      className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="">Select Layout...</option>
                      {layouts.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  ) : mapActionType === 'obs_scene' && obsScenes.length > 0 ? (
                    <select
                      value={mapActionTarget}
                      onChange={(e) => setMapActionTarget(e.target.value)}
                      className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="">Select OBS Scene...</option>
                      {obsScenes.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={mapActionTarget}
                      onChange={(e) => setMapActionTarget(e.target.value)}
                      placeholder="Optional target / scene / note"
                      className="md:col-span-3 bg-[#151722] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    />
                  )}
                  <button
                    type="submit"
                    className="md:col-span-2 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Map</span>
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </section>
      )}

      {/* Voice & TTS Co-Host Studio */}
      {subTab === 'voice' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Voice & Text-to-Speech Routing</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Synthesizes live co-host voice audio (Gemini TTS or browser fallback) with zero double-audio echo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onUpdateSettings({ ttsEnabled: !settings.ttsEnabled })}
            className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors ${
              settings.ttsEnabled
                ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                : 'bg-[#151722] border-white/10 text-slate-400'
            }`}
          >
            {settings.ttsEnabled ? 'Voice Co-Host Enabled' : 'Voice Co-Host Disabled'}
          </button>
        </div>

        {/* What Gets Read Aloud (Streamer Only / Selective / Everyone + Busy-Chat Cooldown) */}
        <div className="p-4 rounded-xl bg-[#0D0E15] border border-white/8">
          <TtsFilterPanel
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            hideAudiencePicker
          />
        </div>

        {/* Audio Output Target (Fixes Studio + OBS echo) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-300">Audio Playback Destination</p>
            {settings.ttsReadMode === 'streamer_only' && (
              <span className="text-[11px] text-amber-300">
                Overridden to Studio Headphones while Streamer Only mode is active
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {AUDIO_TARGETS.map((target) => {
              const active = (settings.audioOutputTarget || 'studio') === target.id;
              return (
                <button
                  key={target.id}
                  type="button"
                  onClick={() => void onUpdateSettings({ audioOutputTarget: target.id })}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-violet-600/15 border-violet-500 text-white'
                      : 'bg-[#151722] border-white/8 text-slate-300 hover:border-white/20'
                  }`}
                >
                  <p className="text-xs font-semibold">{target.label}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{target.hint}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {VOICES.map((v) => {
            const selected = settings.ttsVoice === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => void onUpdateSettings({ ttsVoice: v.id })}
                className={`p-3.5 rounded-xl border text-left transition-colors ${
                  selected
                    ? 'bg-blue-600/15 border-blue-500 text-white'
                    : 'bg-[#151722] border-white/8 text-slate-300 hover:border-white/20'
                }`}
              >
                <p className="text-sm font-semibold">{v.id}</p>
                <p className="text-xs text-slate-400 mt-0.5">{v.tone}</p>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300" htmlFor="tts-style-input">
              Voice Delivery Style
            </label>
            <input
              id="tts-style-input"
              type="text"
              value={ttsStyleDraft}
              onChange={(e) => {
                setTtsStyleDraft(e.target.value);
                debouncedSave('ttsStyle', { ttsStyle: e.target.value });
              }}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-300" htmlFor="tts-freq-slider">
                Voice Speaking Frequency
              </label>
              <span className="font-mono-tabular text-blue-300">{ttsFreqDraft}%</span>
            </div>
            <input
              id="tts-freq-slider"
              type="range"
              min={0}
              max={100}
              value={ttsFreqDraft}
              onChange={(e) => {
                const v = Number(e.target.value);
                setTtsFreqDraft(v);
                debouncedSave('ttsSpeakingFreq', { ttsSpeakingFreq: v / 100 }, 250);
              }}
              className="w-full accent-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <input
            type="text"
            value={voiceTestLine}
            onChange={(e) => setVoiceTestLine(e.target.value)}
            aria-label="Test voice phrase"
            className="flex-1 min-w-[240px] bg-[#151722] border border-white/10 rounded-lg px-3.5 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={handleRunVoiceTest}
            disabled={testingVoice}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap inline-flex items-center gap-2 transition-colors"
          >
            <Volume2 className="w-4 h-4" />
            <span>{testingVoice ? 'Synthesizing...' : 'Test Co-Host Voice'}</span>
          </button>
        </div>
        {voiceTestNote && <p className="text-xs text-blue-300">{voiceTestNote}</p>}

        {/* Voice Wake-Word & Microphone Calibration */}
        <div className="pt-4 border-t border-white/8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-emerald-400" />
                <span>Hands-Free Wake-Word &amp; Mic Calibration</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Customize your hands-free wake word, cooldown between voice triggers, and verify mic input levels.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void toggleMicTest()}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                testingMic
                  ? 'bg-rose-600/20 border-rose-500/50 text-rose-200'
                  : 'bg-[#151722] hover:bg-white/10 border-white/10 text-slate-200'
              }`}
            >
              {testingMic ? 'Stop Mic Test' : 'Test Mic Level'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400" htmlFor="mic-device-select">
                Microphone Input
              </label>
              <select
                id="mic-device-select"
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
              >
                <option value="">System Default Microphone</option>
                {micDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400" htmlFor="wake-word-input">
                Custom Wake Word (optional)
              </label>
              <input
                id="wake-word-input"
                type="text"
                value={wakeWordDraft}
                onChange={(e) => {
                  setWakeWordDraft(e.target.value);
                  debouncedSave('voiceWakeWord', { voiceWakeWord: e.target.value });
                }}
                placeholder={`Default: "Hey ${settings.botName}"`}
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400" htmlFor="voice-cd-input">
                Voice Trigger Cooldown (s)
              </label>
              <input
                id="voice-cd-input"
                type="number"
                min={1}
                max={60}
                value={voiceCdDraft}
                onChange={(e) => {
                  const val = Math.max(1, Number(e.target.value));
                  setVoiceCdDraft(val);
                  debouncedSave('voiceCmdCooldownSec', { voiceCmdCooldownSec: val });
                }}
                className="w-full bg-[#151722] border border-white/10 rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-white"
              />
            </div>
          </div>

          {testingMic && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Live Microphone Input Level</span>
                <span className="font-mono-tabular text-emerald-300">{micLevel}%</span>
              </div>
              <div className="h-2 rounded-full bg-[#0D0E15] overflow-hidden border border-white/8">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 via-blue-400 to-violet-400 transition-all duration-75"
                  style={{ width: `${micLevel}%` }}
                />
              </div>
            </div>
          )}
          {micError && <p className="text-xs text-amber-300">{micError}</p>}
        </div>
      </section>
      )}

      {/* Avatar & Custom PNGTuber Customization */}
      {subTab === 'avatar' && (
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h2 className="text-base font-semibold text-white">Animated Co-Host Avatars &amp; PNGTuber</h2>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              Built-in avatars (<strong className="text-slate-200">Bruiser Live</strong>,{' '}
              <strong className="text-slate-200">Vanguard</strong>,{' '}
              <strong className="text-slate-200">Strategist</strong>, and{' '}
              <strong className="text-slate-200">Phantom</strong>) animate naturally with talking mouth movement and expression reactions while preserving full artwork detail. Click any expression on the right to preview on the left studio stage and OBS overlay.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-400 md:text-right">
              Preview Expression &amp; Talking Animation (4s)
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'idle', label: 'Listening' },
                  { id: 'speaking', label: 'Speaking' },
                  { id: 'hyped', label: 'Hyped' },
                  { id: 'sarcastic', label: 'Sarcastic' },
                  { id: 'alert', label: 'Alert' },
                ] as Array<{ id: AvatarExpression; label: string }>
              ).map((expr) => {
                const isActive = currentExpression === expr.id;
                return (
                  <button
                    key={expr.id}
                    type="button"
                    onClick={() => void onPreviewExpression(expr.id)}
                    className={`px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                      isActive
                        ? 'bg-violet-600 border-violet-500 text-white font-semibold'
                        : 'bg-[#151722] hover:bg-white/10 border-white/10 text-slate-300'
                    }`}
                  >
                    {expr.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {AVATAR_OPTIONS.map((av) => {
            const active = settings.avatarId === av.id;
            const previewTalking = active && currentExpression !== 'idle' && currentExpression !== 'thinking';
            return (
              <button
                key={av.id}
                type="button"
                onClick={() => void onUpdateSettings({ avatarId: av.id })}
                className={`p-3 rounded-xl border flex items-center gap-3 text-left transition-colors ${
                  active
                    ? 'bg-violet-600/15 border-violet-500'
                    : 'bg-[#151722] border-white/8 hover:border-white/20'
                }`}
              >
                {av.id === 'cyber-live' ? (
                  <div className="w-12 h-12 rounded-xl bg-[#0D0E15] border border-violet-500/35 flex items-center justify-center shrink-0 overflow-hidden">
                    <AvatarStage
                      avatarId="cyber-live"
                      expression={currentExpression}
                      botName=""
                      size="sm"
                    />
                  </div>
                ) : (
                  <img
                    src={previewTalking && av.talkingImageUrl ? av.talkingImageUrl : av.imageUrl}
                    alt={av.name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-cover shrink-0 bg-black"
                  />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{av.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">{av.role}</p>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => void onUpdateSettings({ avatarId: 'custom' })}
            className={`p-3 rounded-xl border flex items-center gap-3 text-left transition-colors ${
              settings.avatarId === 'custom'
                ? 'bg-violet-600/15 border-violet-500'
                : 'bg-[#151722] border-white/8 hover:border-white/20'
            }`}
          >
            {hasCustomAvatar ? (
              <img
                src={settings.customAvatarIdleUrl || settings.customAvatarTalkingUrl}
                alt="Custom PNGTuber avatar"
                className="w-12 h-12 rounded-xl object-cover shrink-0 bg-black"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-[#0D0E15] border border-dashed border-white/15 flex items-center justify-center text-slate-400 shrink-0">
                <Upload className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">Custom</p>
              <p className="text-[11px] text-slate-400 truncate">
                {hasCustomAvatar ? '5 Expression Slots' : 'Upload PNG / GIF'}
              </p>
            </div>
          </button>
        </div>

        {/* Custom PNGTuber 5-Slot Upload Controls */}
        <div className="rounded-xl bg-[#151722] border border-white/8 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-200">
              Custom PNGTuber Expression Slots (Idle + 4 Reaction States)
            </p>
            {hasCustomAvatar && (
              <button
                type="button"
                onClick={() =>
                  void onUpdateSettings({
                    avatarId: 'cyber-live',
                    customAvatarIdleUrl: '',
                    customAvatarTalkingUrl: '',
                    customAvatarHypedUrl: '',
                    customAvatarSarcasticUrl: '',
                    customAvatarAlertUrl: '',
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-[11px] text-rose-300 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear All Custom Art</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {(
              [
                { slot: 'idle', label: 'Idle', hasVal: Boolean(settings.customAvatarIdleUrl), tone: 'text-violet-400' },
                { slot: 'talking', label: 'Talking', hasVal: Boolean(settings.customAvatarTalkingUrl), tone: 'text-blue-400' },
                { slot: 'hyped', label: 'Hyped', hasVal: Boolean(settings.customAvatarHypedUrl), tone: 'text-emerald-400' },
                { slot: 'sarcastic', label: 'Sarcastic', hasVal: Boolean(settings.customAvatarSarcasticUrl), tone: 'text-amber-400' },
                { slot: 'alert', label: 'Alert', hasVal: Boolean(settings.customAvatarAlertUrl), tone: 'text-rose-400' },
              ] as const
            ).map((item) => (
              <label
                key={item.slot}
                className={`px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer inline-flex items-center gap-2 transition-colors ${
                  item.hasVal
                    ? 'bg-violet-600/15 border-violet-500/40 text-white'
                    : 'bg-[#1D2030] hover:bg-white/10 border-white/10 text-slate-200'
                }`}
              >
                <Upload className={`w-3.5 h-3.5 ${item.tone}`} />
                <span>{item.hasVal ? `Replace ${item.label}` : `Upload ${item.label}`}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => handleAvatarUpload(item.slot, e.target.files?.[0])}
                />
              </label>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">
            Supports transparent PNG, WebP, JPG, or animated GIF (max 1.4 MB each). Missing mood slots automatically fall back to Talking or Idle.
          </p>
        </div>

        {uploadError && (
          <p
            role="alert"
            className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2"
          >
            {uploadError}
          </p>
        )}
      </section>
      )}
    </div>
  );
}
