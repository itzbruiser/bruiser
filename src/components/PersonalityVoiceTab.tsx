import { useEffect, useState } from 'react';
import { Check, RefreshCw, Volume2 } from 'lucide-react';
import {
  AVATAR_OPTIONS,
  type AiProviderId,
  type AvatarExpression,
  type BruiserSettings,
  type PersonalityPreset,
  type ResponseLength,
  type TtsVoiceName,
} from '../types/bruiser.ts';

interface PersonalityVoiceTabProps {
  settings: BruiserSettings;
  onUpdateSettings: (patch: Partial<BruiserSettings>) => Promise<void>;
  onTestVoice: (text?: string) => Promise<void>;
  onPreviewExpression: (expr: AvatarExpression) => Promise<void>;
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

export function PersonalityVoiceTab({
  settings,
  onUpdateSettings,
  onTestVoice,
  onPreviewExpression,
}: PersonalityVoiceTabProps) {
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceTestLine, setVoiceTestLine] = useState(
    'Chat, lock in! We are not losing this match on my watch.',
  );
  const [customPromptDraft, setCustomPromptDraft] = useState(settings.customPersonalityPrompt);
  const [savedPrompt, setSavedPrompt] = useState(false);
  const [providerStatus, setProviderStatus] = useState<{
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    ollamaAvailable: boolean;
    ollamaModels: string[];
    ollamaBaseUrl: string;
  } | null>(null);
  const [checkingProviders, setCheckingProviders] = useState(false);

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
  }, []);

  const handleSaveCustomPrompt = async () => {
    await onUpdateSettings({ customPersonalityPrompt: customPromptDraft });
    setSavedPrompt(true);
    window.setTimeout(() => setSavedPrompt(false), 1800);
  };

  const handleRunVoiceTest = async () => {
    setTestingVoice(true);
    try {
      await onTestVoice(voiceTestLine);
    } finally {
      setTestingVoice(false);
    }
  };

  const activeProvider: AiProviderId = settings.aiProvider || 'gemini';

  return (
    <div className="space-y-6">
      {/* Personality Engine */}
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
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Balanced Co-Host)</option>
                  <option value="gemini-helium">gemini-helium (Ultra-Fast Chat)</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (High Volume)</option>
                  <option value="gemma-4-26b-a4b-it">gemma-4-26b-a4b-it (Gemma 4 26B MoE)</option>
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
                    value={settings.ollamaModel || providerStatus.ollamaModels[0]}
                    onChange={(e) => void onUpdateSettings({ ollamaModel: e.target.value })}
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
                    value={settings.ollamaModel || 'llama3.2'}
                    onChange={(e) => void onUpdateSettings({ ollamaModel: e.target.value })}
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
            Ollama is not detected at <span className="font-mono-tabular text-blue-300">{providerStatus.ollamaBaseUrl}</span>. Install{' '}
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
            Add <span className="font-mono-tabular">OPENAI_API_KEY</span> to your <span className="font-mono-tabular">.env</span> file and restart the server.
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
              Co-Host Display Name
            </label>
            <input
              id="bot-name-input"
              type="text"
              value={settings.botName}
              onChange={(e) => void onUpdateSettings({ botName: e.target.value || 'Bruiser' })}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-violet-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-300" htmlFor="spontaneous-slider">
                Spontaneous Chat Rate
              </label>
              <span className="font-mono-tabular text-violet-300">
                {Math.round(settings.spontaneousChance * 100)}%
              </span>
            </div>
            <input
              id="spontaneous-slider"
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.spontaneousChance * 100)}
              onChange={(e) =>
                void onUpdateSettings({ spontaneousChance: Number(e.target.value) / 100 })
              }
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
      </section>

      {/* Voice & TTS Co-Host Studio */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Gemini Voice & Text-to-Speech</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Synthesizes live co-host voice audio with Gemini Flash Lite TTS and routes it to Studio & OBS.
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
              value={settings.ttsStyle}
              onChange={(e) => void onUpdateSettings({ ttsStyle: e.target.value })}
              className="w-full bg-[#151722] border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="font-medium text-slate-300" htmlFor="tts-freq-slider">
                Voice Speaking Frequency
              </label>
              <span className="font-mono-tabular text-blue-300">
                {Math.round(settings.ttsSpeakingFreq * 100)}%
              </span>
            </div>
            <input
              id="tts-freq-slider"
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.ttsSpeakingFreq * 100)}
              onChange={(e) =>
                void onUpdateSettings({ ttsSpeakingFreq: Number(e.target.value) / 100 })
              }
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
            <span>{testingVoice ? 'Synthesizing...' : 'Test Gemini Voice'}</span>
          </button>
        </div>
      </section>

      {/* Avatar Customization */}
      <section className="bg-[#11121A] border border-white/8 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Virtual Co-Host Avatar</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Select an animated studio avatar and preview real-time expressions synced to OBS.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['idle', 'speaking', 'hyped', 'sarcastic', 'alert'] as AvatarExpression[]).map(
              (expr) => (
                <button
                  key={expr}
                  type="button"
                  onClick={() => void onPreviewExpression(expr)}
                  className="px-3 py-1.5 rounded-lg bg-[#151722] hover:bg-white/10 border border-white/10 text-xs text-slate-300 capitalize transition-colors"
                >
                  {expr}
                </button>
              ),
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {AVATAR_OPTIONS.map((av) => {
            const active = settings.avatarId === av.id;
            return (
              <button
                key={av.id}
                type="button"
                onClick={() => void onUpdateSettings({ avatarId: av.id })}
                className={`p-4 rounded-xl border flex items-center gap-4 text-left transition-colors ${
                  active
                    ? 'bg-violet-600/15 border-violet-500'
                    : 'bg-[#151722] border-white/8 hover:border-white/20'
                }`}
              >
                <img
                  src={av.imageUrl}
                  alt={av.name}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-xl object-cover shrink-0 bg-black"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">{av.name}</p>
                  <p className="text-xs text-slate-400">{av.role}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
